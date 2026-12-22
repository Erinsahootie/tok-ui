# ● tok-ui examples — embedding by audience

Version 0.6.0. Install first (`bash build.sh install`, default
`~/.local`), or work from the source tree. Full contract:
`../SPEC.md`; packaging: `../PACKAGING.md`.

## Component authors (.tui + JS)

- `hello.tui` — static component:
  `tokui hello.tui --html hello.html --ppm hello.ppm --w 480 --h 320`
- `round3.tui` — split pane, caret/selection, triggered
  context menu, delayed tooltip, scroll feed:
  `tokui round3.tui --html round3.html --ppm round3.ppm --w 960 --h 640`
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
One current component, single-threaded, errors are values.

## C hosts

`hello.c` in this directory. Against an install:

```sh
PKG_CONFIG_PATH=~/.local/lib/pkgconfig \
  cc hello.c -o hello $(pkg-config --cflags --libs tokui)
./hello   # writes hello.ppm
```

`tokui.h` documents ownership, caps, threading (single),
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

The agent door client is `runtime/agent/agent_demo.py`
(installed: `share/tok-ui/agent/`): identity + scoped grants,
state snapshot/diff, attributed dispatch through the same
door as clicks, visible denial, host STOP. Design:
`~/workspace/rustos-agentic/AGENTIC.md` (not in the tarball).
