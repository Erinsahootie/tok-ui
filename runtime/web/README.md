# rustos browser door v1 (web-component shell, Stage 4 client)

The same Bright & Cool desktop as the on-hardware shell, in a
browser tab: left vertical OS dock that swaps per focused app
(R1), WM windows with drag / 8-edge resize / snap ghost /
min-max-restore-close in the settled glyphs (R2), launcher,
terminal, files, settings, system panels (R3). State lives in
the existing pure-JS models in `../shell/` — this folder adds
only the browser host + services seam, no model copies.

## Open it

No build, no server needed for the mock desktop:

```sh
# from the tok-ui checkout, either open the file directly…
xdg-open runtime/web/index.html
# …or serve the repo root (any static server) and visit
#   /runtime/web/index.html
python3 -m http.server 8000
```

`index.html` loads `../shell/dock-model.js`, `wm-model.js`,
`apps-model.js` and `./web-shell.js` by relative path, which
is why it lives in `runtime/web/` rather than `examples/`:
the models stay single-sourced and the page works from
`file://` or any static host that serves the checkout.

## What is mock, what is real

- **Real:** all desktop behaviour — dock publish/swap, WM
  geometry/focus/snap, launcher ranking, terminal scrollback/
  history, files navigation clamping, settings validation.
  These are the same models the hardware shell mirrors.
- **MOCK (badged in the page, top-right, and in every result):**
  the default services adapter. `system.info`, `seat.info`,
  `files.list` (a tiny invented `/mock-home` tree) and
  `process.run` (`echo`/`help`/`uname`/`whoami`/`pwd` only)
  are answered in-page. No machine is attached; nothing here
  reads a real disk or runs a real command. Settings "Save"
  is in-page only and says so.
- **Stub, protocol-real:** the WebSocket transport in
  `web-shell.js` (`createWebSocketServices`). It speaks the
  rust-services NDJSON shapes `runtime.tok`/`prelude.js`
  already use — `hello` with the user-entered capability
  token first, then `{v:1,id,type:"request",method,params}`,
  `{id,ok,result|error{code,message}}` replies,
  `{type:"event",event,data}` pushes (`process.output`
  carries `data_base64`). The token is typed into a password
  field, cleared from the DOM on Connect, held only in a
  closure until hello is framed, then dropped; it is never
  baked in and never written to web storage. There is **no
  rust-services WebSocket door yet**, so Connect fails
  visibly (status line in the panel) and the desktop stays
  on labelled MOCK. That failure is the honest current state,
  not a bug in the page.

## Services seam

Both transports implement one adapter (see `web-shell.js`
header): `system.info()`, `files.list(path)`,
`process.run(argv, opts)` / `input(handle, text)` /
`resize(handle, cols, rows)`, `seat.info()`, `on(event, fn)`,
`call(method, params)`, `status()`, `close()`. Promises
reject as `Error("<code>: <message>")`, matching
`prelude.js` `services.call`, so denials render instead of
crashing. Swapping mock → live is `shell.setServices(ws)`
after a successful hello; if the hello reply carries
`roots`, the first becomes the Files root.

## Next seam (rustos / Dr side, not this folder)

A WebSocket door in front of rust-services: accept a socket,
read one NDJSON `hello` line, verify the token with the same
capability gate as the Unix socket (remote scope should be
narrower — Stage 4 login + reduced grants), then relay
request/reply/event lines unchanged. The client above needs
no protocol change when that lands; only the URL Erin types.
Decisions owed there: TLS/auth beyond the token, origin
policy, whether `process.run {pty:true}` is grantable
remotely (terminal here is command-at-a-time until then),
and the granted root(s) returned in the hello reply.

## Tests

```sh
node runtime/web/web-shell.test.mjs   # 90 checks, no deps
```

Drives every control through the wiring (dock swap/actions,
drag/resize/min/max/restore/close/snap/dblclick, launcher,
terminal, files, settings, sysinfo), the mock contract, and
the WebSocket stub against a fake socket (hello-first,
batched NDJSON, denial, refusal, no-server failure), plus
page-contract checks (models loaded, no web-storage use,
inline script parses). No screenshot: no browser tooling in
the sandbox — first visual proof is opening it on a real
device (on-box proof owed, see coordinator).
