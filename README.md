# tok-ui

A small, opinionated UI framework written in Tok, for the web AND
for rustos. Grid/flex/Tailwind/Bootstrap-style, but ours: fast,
simple, token-lean. Stage 1: structure + style + layout.
Stage 2: a formal draw list + CPU rasterizer.

One source file compiles at build time to:

- **HTML + CSS** for the browser (semantic HTML, one stylesheet,
  Pluto palette as CSS custom properties)
- **A native scene** (JSON, layout resolved) for rustos/Pluto
- **A draw list** (JSON + compact binary `.tdl`): paint-only ops
  — `clip_push/pop`, `fill_rect`, `border_rect`, `glyph_blit`
  (shelf-packed glyph atlas travels with the list), `line`,
  `fill_circle`, `ring` — that browser canvas, Pluto, the
  rustos framebuffer and RustV bare metal all paint the same
  way. The built-in CPU rasterizer in Tok (SDF corner coverage,
  source-over alpha blending) is the reference painter and
  paints it to PPM; `demo-canvas.html` replays the same ops on
  a browser canvas.

```tok-ui
window "rustos" {
  dock {
    button "Files" icon=folder primary
    button "Term" icon=term ghost
    spacer
    label "21:59" icon=clock dim
  }
}
```

30 primitives (row/col/grid/stack, panel/card/window/dock/menu/
dialog/tabs, button/label/input/toggle/slider/progress/badge/
icon/image, list/item, heading/avatar/spinner/toast), a 4px
spacing scale, Pluto palette tokens, monospace type so text
measures the same in both outputs. Full design in
[SPEC.md](SPEC.md).

## Build and run

```sh
./build.sh            # compiles tokui.tok with ../tok-lang, regenerates demo
./tokui demo.tui --html demo.html --scene demo.json --ppm demo.ppm --w 960 --h 640
python3 tests/run_tests.py
```

`tokui FILE.tui [--html OUT] [--scene OUT] [--ppm OUT]
[--w N] [--h N] [--check]` — compile errors are
`tokui: FILE: line N: MESSAGE`, exit 1.

Demo: [demo.tui](demo.tui) → [demo.html](demo.html) +
[demo.json](demo.json) + [demo.png](demo.png) (native render,
43 components, 82 paint ops). Bench: a generated 1,102-component
tree compiles to a scene in ~3.5 ms average (20 runs, this
sandbox, process startup included).

## Honest limits (Stages 1+2)

- The compiler alone has no reactivity; the runtime (below)
  binds ids/events/state through tok-js.
- No text wrapping/shrink: long text overflows its box.
- `image` is a placeholder box; no file loading.
- Native scene is resolved for one viewport; no breakpoints.
- Caps: 8,192 components, 32,768 scene ops, 131,072 draw ops,
  512 atlas glyphs, 256 KiB of text, viewport up to 1920×1200.
- Blending is true SWAR (R/B in 32-bit lanes of one i64, G
  same lane math; see SPEC) and needs a bitwise-capable Tok
  (landed local in tok-lang 2026-12-16, unpushed then).
  Canvas replay
  edge pixels differ slightly (browser AA vs our SDF).
- Text measure is monospace-approximate in the browser (real
  mono advance ≠ exactly 12px); boxes match, glyphs may differ
  by a few pixels.

Stage 3 / runtime v1: `runtime/` hosts one component
(.tui + tok-js logic) against the rust-services hardware
layer -- services.call Promises with capability denial as a
visible rejection, ui.template/update rendering through the
draw list, scripted click injection, demo files panel, 28
end-to-end checks, click->repaint median ~37 ms. Honest
seams: rendering shells out to the tokui compiler per frame,
clicks are scripted until real seat input lands, and it runs
one component at a time. Build/run in runtime/README.md
(`bash build.sh` if the exec bit is missing). Still ahead:
real input, compositor host, component reuse, text wrapping,
real images, wgpu painter, shell v1.

Erinsahootie/tok-ui (Stages 1+2 at f8f75d7, runtime v1 in
the follow-up commit). MIT, like the rest of the Tok family.
