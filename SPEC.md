# tok-ui — SPEC (Stages 1+2)

A small, opinionated UI framework written in Tok, for the web AND
for rustos. Grid/flex/Tailwind/Bootstrap-style, but ours: fast,
simple, token-lean. Not a Tailwind copy — a fixed kit of ~30
primitives with opinionated defaults, so a screen reads in a
handful of lines and an AI (or a human) spends few tokens writing
it.

## Architecture: one source, two outputs, compiled at build time

Tok has no browser/WASM target today, so tok-ui is a **compiler
written in Tok** that runs at build time. One token-lean source
file (`.tui`) compiles to:

- **(a) HTML + CSS** for the browser — semantic HTML, one
  generated stylesheet, flex/grid CSS, palette as CSS custom
  properties.
- **(b) A native scene** — a JSON display list (painted boxes,
  text runs, icons, lines; layout already resolved to x/y/w/h for
  a given viewport) for rustos/Pluto on hardware.
- **(c) A formal draw list** (Stage 2) — the scene lowered to
  paint-only ops (below), in JSON and in a compact binary
  encoding. This is the contract every host paints: browser
  canvas, Pluto, the rustos framebuffer, RustV bare metal. A CPU
  rasterizer in Tok is the reference painter; a wgpu painter can
  consume the same ops later.

Same source, same layout rules, same tokens, all outputs. The
built-in rasterizer paints the draw list to a PPM image so the
native path is visible and pixel-testable without hardware.

Stages 1+2 are **structure + style + layout + painting only**. No reactivity,
state, or events yet. HTML output carries `id` (from the `id=`
prop) and `data-kind` attributes so a later stage can bind tok-js
behaviour to the same tree; the native scene carries the same ids
in its ops. That binding does not exist yet — say so plainly.

Working name `tok-ui` (Erin's to rename).

## Syntax

```
window "Files" {
  dock {
    button "Files" icon=folder
    button "Term" icon=term ghost
    spacer
    label "21:59" dim
  }
  row gap=3 pad=4 grow=1 {
    panel grow=1 {
      list {
        item "Documents" icon=folder sel
        item "Pictures" icon=image
      }
    }
    col w=220 gap=3 {
      card {
        label "Storage" bold
        progress 62
        label "62% used" dim
      }
      toggle "Wi-Fi" on
      slider 40
      input "Search"
    }
  }
}
```

Grammar, complete:

```
file  ::= node
node  ::= IDENT [STRING | INT] {prop | flag} ["{" {node} "}"]
prop  ::= IDENT "=" (INT | IDENT | STRING)
flag  ::= IDENT                      (from the flag set below)
```

- One root node per file. `//` comments. Whitespace is free;
  children are separated by whitespace alone (a child starts
  where a primitive name appears that is not a prop or flag).
- The optional positional argument is the node's text
  (`button "Files"`), or its value for `progress`/`slider`
  (`progress 62`), or the icon name for `icon` (`icon folder`).
- Unknown primitive, unknown prop, bad prop value, unknown icon,
  children on a leaf primitive, unclosed brace: clean compile
  error `tokui: FILE: line N: MESSAGE`, exit 1. Never a crash.

### Props (all optional, opinionated defaults)

| Prop | Values | Meaning |
|---|---|---|
| `gap` | 0–16 | spacing between children, in 4px scale steps |
| `pad` | 0–16 | inner padding, in 4px scale steps |
| `w`, `h` | px | fixed width / height |
| `grow` | int | share of leftover main-axis space (flex-grow) |
| `cols` | int ≥ 1 | grid column count |
| `align` | `start center end stretch` | cross-axis alignment |
| `justify` | `start center end between` | main-axis distribution |
| `icon` | icon name | leading icon (button/item/tab/label) |
| `id` | ident/string | carried to HTML `id` / scene op `id` |

### Flags

`primary` `ghost` `danger` (button variants), `sel` (selected
item/tab), `on` (toggle), `dim` (muted text), `bold`.

## Primitives (30)

Every primitive compiles in both outputs.

| Group | Primitives |
|---|---|
| Layout (7) | `row` `col` `grid` `stack` `spacer` `divider` `scroll` |
| Surfaces (8) | `panel` `card` `window` `dock` `menu` `dialog` `tabs` `tab` |
| Controls (9) | `button` `label` `input` `toggle` `slider` `progress` `badge` `icon` `image` |
| Collections (2) | `list` `item` |
| Extras (4) | `heading` `avatar` `spinner` `toast` |

Defaults that carry the opinion:

- Containers lay out as a column unless named otherwise
  (`row`, `dock`, `tabs` are rows; `grid` is a grid; `stack`
  overlaps children full-box, paint order = source order).
- `window`/`dialog` get a 40px title bar (title text + window
  dots) and padded content. `dock` is a 56px centred bar.
  `menu`/`list` are tight columns of `item`s. `scroll` is a
  column that clips (native) / scrolls (web).
- `button` is 36px tall; default is the hover-grey surface,
  `primary` is accent blue, `ghost` is transparent until hover
  (web) / flat (native), `danger` is red.
- `spacer` grows by default — `button … spacer label` pins the
  label to the far end with no other props.
- Icons are a fixed set, unknown name is a compile error:
  `folder file term clock wifi gear search home star plus x
  check trash music image user bell power arrow`.

## Design tokens

Pluto palette, one source of truth, emitted as CSS custom
properties on the web side and as the same hex values in the
native scene:

| Token | Value | Use |
|---|---|---|
| `--bg` | `#2E2E2E` | app background |
| `--surface` | `#383838` | panel/card/dock fill |
| `--hover` | `#434343` | hover / default button |
| `--border` | `#4A4A4A` | hairlines |
| `--text` | `#F2F2F2` | primary text |
| `--dim` | `#A8A8A8` | muted text |
| `--accent` | `#3E88FF` | primary actions, selection |
| `--secondary` | `#A1C0EB` | secondary accents |
| `--purple` | `#CF7DFF` | highlights |
| `--danger` | `#E5484D` | destructive |
| `--ok` | `#46A758` | success |

- Spacing: 4px scale — `gap=3` is 12px, `pad=4` is 16px.
- Radius: 6 / 10 / 14px (controls / panels / windows+dock);
  pills and avatars are fully round.
- Type: monospace stack (`ui-monospace, SFMono-Regular, Menlo,
  Consolas, monospace`) at 14px base, 18px heading, 12px small.
  Mono is deliberate: it is the Tok/rustos voice, and it makes
  text measure identical in the browser and on hardware.

### Text measure (honest approximation)

Layout measures text as monospace: 12px advance per character at
base size (the native bitmap font is 5×7 scaled ×2, 6px cell →
12px advance, 14px tall), 18px advance for `heading` (×3). The
browser side uses a real monospace font at 14px, whose advance is
close to but not exactly 12px, so a text-heavy row may differ by
a few pixels between outputs. Boxes, gaps, and alignment match;
glyphs do not pretend to.

## Layout rules

A small flex/grid engine in Tok, run once at compile time for
the native scene (the browser runs the same rules as CSS):

- **Intrinsic size** per primitive (button = text + padding,
  input = 180×36, toggle = label + 48, …); containers measure
  from children + padding + gaps.
- **Row/col**: children get intrinsic (or `w`/`h`) size on the
  main axis; leftover space is shared by `grow` weights, else
  distributed by `justify` (`between` = equal extra gaps).
  Cross axis: `align` (default `stretch` for row/col, `center`
  for dock/tabs).
- **Grid**: `cols` equal tracks, rows sized to their tallest
  child, `gap` between tracks and rows.
- **Overflow**: children keep their size and may overflow the
  box (clipped by `scroll`, else painted over). No shrinking,
  no wrapping in Stage 1 — say so, don't fake it.
- Root fills the viewport (`--w`/`--h`, default 960×640).

## Output formats

### HTML + CSS

One self-contained page: `<style>` with the tokens as custom
properties plus one class per primitive, then semantic HTML
(`button`, `input`, `ul`/`li`, `h2`, …) with inline styles only
where a prop deviates from the primitive default. Icons are
inline SVG (stroke `currentColor`). `id=` and `data-kind`
attributes are emitted for later tok-js binding.

### Native scene (JSON display list)

```json
{"viewport":[960,640],"ops":[
  {"op":"rect","x":0,"y":0,"w":960,"h":640,"fill":"#2E2E2E","r":0},
  {"op":"text","x":24,"y":18,"text":"Files","color":"#F2F2F2","scale":2},
  {"op":"icon","x":16,"y":580,"w":20,"h":20,"icon":"folder","color":"#F2F2F2"}
]}
```

Ops: `rect` (fill + corner radius `r`), `text` (bitmap scale),
`icon`, `line`, `circle`, `ring` (spinner), `border` (fill +
border colour + `width` + `r`; Stage 2 merged the old two-rect
border into one op). Paint order is op order. Ops inside a
`scroll` carry a `clip` box. Ops from a node with `id=` carry
that `id`. The scene is the layout-level view; hosts paint the
draw list below, not the scene.

### Draw list (Stage 2, version 1)

The scene lowered to paint-only ops. Text is resolved to glyph
blits and icons to line/circle/ring ops at compile time, so a
host needs no font, icon set, or layout knowledge. Colours are
`#RRGGBBAA`. Paint order is op order; unknown op kinds are
skipped by the reference painter, never a crash.

| Op | Fields | Meaning |
|---|---|---|
| `clip_push` | `x y w h` | intersect current clip with rect |
| `clip_pop` | — | restore previous clip (pop on empty stack is ignored) |
| `fill_rect` | `x y w h r color` | rounded rect fill |
| `border_rect` | `x y w h r width fill color` | fill (may be transparent) + border ring |
| `glyph_blit` | `ax ay w h x y color` | atlas alpha rect tinted by `color`, blitted at `x,y` |
| `line` | `x1 y1 x2 y2 width color` | capsule line, round caps |
| `fill_circle` | `cx cy r color` | filled circle |
| `ring` | `cx cy r width partial color` | ring stroke; `partial=1` omits the bottom-left quadrant (spinner/wifi) |

JSON encoding: `{"format":"tok-ui-draw","version":1,
"viewport":[w,h],"atlas":{...},"ops":[...]}` — portable and
debuggable; the demo page `demo-canvas.html` embeds it and
replays the same ops on a browser `<canvas>`.

**Glyph atlas.** Glyphs (char × scale) are shelf-packed into a
256px-wide alpha atlas: left-to-right into shelves (rows), a
shelf is as tall as its tallest glyph, 1px padding between
glyphs. The atlas travels with the draw list (base64 in JSON,
raw bytes in binary), so hosts never need the font. Today glyph
sizes are 10×14 (scale 2) and 15×21 (scale 3) from the 5×7
bitmap font; the packing mechanism is size-general.

**Binary encoding (`.tdl`)** — the RustV/bare-metal artifact.
Header, 16 bytes: magic `TDL`, version `u8` (=1), viewport
w/h `u16le`, atlas w/h `u16le`, op count `u32le`. Then atlas
alpha bytes (`w*h`). Then ops, fixed 32 bytes each,
little-endian:

```
 0 kind u8    1 alpha u8    2 r u16     4 x i16    6 y i16
 8 w i16     10 h i16      12 col RGB   15 auxcol RGB
18 aux i16   20 ax u16     22 ay u16    24 auxalpha u8  25..31 zero
```

Kind ids in table order (`clip_push`=0 … `ring`=7). Field
meanings match the JSON names (`line`: w/h are x2/y2;
`fill_circle`/`ring`: x/y are cx/cy; `border_rect`: col/alpha
are the fill, auxcol/auxalpha the border, aux the width;
`ring`: ax is `partial`). A parser must reject bad magic,
unsupported version, out-of-range viewport, and truncation
with a clean error — `tokui --paint FILE.tdl` is the reference
host and does exactly that.

### CPU rasterizer (reference painter)

Paints a draw list into an RGBA framebuffer (one packed
`0xRRGGBBAA` pixel per i64), starting transparent; the clear is
skipped when the first paint op is an opaque fill covering the
viewport. Every op honours the clip stack.

- **Coverage** is signed-distance, sampled at pixel centres in
  1/256px fixed point: `coverage = clamp(128 - d, 0, 256)`
  where `d` is the signed distance in 1/256px (negative
  inside). Rounded rects, border rings (outer coverage minus
  inner), circles, rings and capsule lines all use it.
  Interior spans and straight border sections take a
  full-coverage fast path; SDF runs only near edges/corners.
- **Blending** is source-over. Effective alpha
  `a = (alpha*coverage + 128) / 256`; channel
  `(s*a*255 + d*da*(255-a) + denom/2) / denom` with
  `denom = 255*out_a`, `out_a = a + (da*(255-a)+127)/255`
  (integer division throughout). Opaque full-coverage spans
  write packed pixels directly.
- **SWAR:** true channel-parallel blending, one pixel at a
  time: R and B ride in 32-bit lanes of one i64 (`R<<32|B`),
  G uses the same lane math. Two pixels per i64 does not fit
  cleanly — the framebuffer is one packed pixel per i64 and a
  neighbouring pixel is not guaranteed the same paint,
  coverage or clip. Opaque dst (`da=255`, the common case)
  reduces the formula above exactly to
  `(s*a + d*(255-a) + 127) / 255` per channel, computed with
  no division: lane `n <= 65152` and `(n + (n>>8) + 1) >> 8`
  equals `n/255` exactly over that range. Partial-alpha dst
  mul-adds the R/B numerators in parallel lanes (each
  `< 2^24`, so lanes never carry into each other), then
  divides each lane by the variable `denom`. Requires a
  bitwise-capable Tok (`& | ^ ~ << >>`, landed local in
  tok-lang 2026-12-16, unpushed as of that date). RISC-V
  assembly compiles; a RISC-V run proof of the bitwise ops
  is still owed on the Tok side, so that is not a run proof.
- **Canvas replay** uses the browser's own anti-aliasing
  (`roundRect` paths, tinted atlas `drawImage`), so edge pixels
  differ slightly from the SDF reference. Geometry, colours and
  glyphs are the same ops; pixel-identity is claimed only for
  hosts running this rasterizer (or a future wgpu painter
  implementing the same coverage formula).

## NOT here (Stages 1+2, honestly)

- No reactivity, state, events, or data binding. Buttons don't
  do anything yet in either output.
- No text wrapping, truncation, or shrink-to-fit. Long text
  overflows its box.
- No animation except the CSS spinner; native spinner is a
  static ring segment.
- No images from files: `image` is a placeholder box (native:
  outlined box with diagonals; web: same via CSS).
- No themes beyond the Pluto tokens; no per-node colour props.
- No responsive breakpoints: the native scene is resolved for
  one viewport; the web page uses the same flex/grid rules and
  reflows, but there is no breakpoint syntax.
- Accessibility is partial: semantic tags on the web side, no
  ARIA roles beyond what the tags imply, nothing native-side.
- No wgpu/GPU painter yet; the CPU rasterizer is the only
  reference painter. No sub-pixel positioning: ops are integer
  pixels, coverage is the only anti-aliasing.
- Caps: 131,072 draw ops, 512 atlas glyphs, atlas 256×512 max.

## Stage 3 sketch (not built)

tok-js binding over the same tree (`id` + events → component
state → re-layout → new draw list), component definitions/reuse
in source, text wrapping, real image loading (an `image_blit`
op), a Pluto/rustos host painting draw lists through the
compositor, and a wgpu painter implementing the same coverage
formula.
