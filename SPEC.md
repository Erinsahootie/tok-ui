# ● tok-ui — SPEC (Stages 1–4 + library, v0.7.0)

A small, opinionated UI framework written in Tok, for the web AND
for rustos. Grid/flex/Tailwind/Bootstrap-style, but ours: fast,
simple, token-lean. Not a Tailwind copy — a fixed kit of 34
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

The compiler is **structure + style + layout + painting**.
Reactivity lives in the runtime (below), not in .tui source.
HTML output carries `id` (from the `id=` prop) and `data-kind`
attributes; the native scene carries the same ids in its ops.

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
| `shrink` | 0–16 | flex-shrink weight (default 1; 0 = rigid) |
| `src` | string | image file (PPM/PAM), relative to the .tui file |
| `alt` | string | image alt text (or positional string with `src=`) |
| `fit` | `contain cover fill` | image fit in its box (default contain) |
| `name` | ident/string | form field name (checkbox/radio/select/textarea/input/toggle) |
| `value` | string/ident/int | field value: textarea/input content, checkbox/radio submitted value, select's chosen option value, an option's submitted value |
| `placeholder` | string | placeholder text (input/textarea/select); overrides the positional string |
| `rows` | 1–32 | textarea visible rows (default 4) |

### Flags

`primary` `ghost` `danger` (button variants), `sel` (selected
item/tab/radio/option), `on` (toggle/checkbox/radio; `checked`
is an alias), `disabled` (any control: greyed paint, HTML
`disabled`/`aria-disabled`), `dim` (muted text), `bold`,
`wrap` / `nowrap` (text wrapping override, see Layout).

Form syntax (the positional string is the label, except
input/textarea where it is the placeholder, as `input` has
always read it; select's positional is its accessible label):

```
checkbox "Wi-Fi on boot" on name=boot id=boot-wifi
checkbox "Locked" on disabled
radio "Dark" sel name=theme value=dark
radio "Light" name=theme value=light
select "Theme" name=theme {
  item "Dark" value=dark
  item "Light" value=light sel
  item "Solarized" disabled
}
select "Pick one" placeholder="Choose..." { item "One" item "Two" }
input placeholder="Name" value="Erin" name=who
textarea "Notes..." rows=3 name=notes value="line one\nline two"
```

`select` children must be `item`s (at least one, at most one
`sel`/`on`); `value=` on the select picks the option whose
`value=` (or text) matches, and must agree with a `sel`
option. With neither, a `placeholder=` shows dimmed (HTML: a
disabled selected placeholder option), else the first option
shows, like a browser. A named radio group may have at most
one checked. All of these are line-numbered compile errors.
The closed select paints the chosen option + a muted-turquoise
chevron; the option popup is the host's, not paint.

## Primitives (34)

Every primitive compiles in both outputs.

| Group | Primitives |
|---|---|
| Layout (7) | `row` `col` `grid` `stack` `spacer` `divider` `scroll` |
| Surfaces (8) | `panel` `card` `window` `dock` `menu` `dialog` `tabs` `tab` |
| Controls (13) | `button` `label` `input` `toggle` `slider` `progress` `badge` `icon` `image` `checkbox` `radio` `select` `textarea` |
| Collections (2) | `list` `item` |
| Extras (4) | `heading` `avatar` `spinner` `toast` |

Defaults that carry the opinion:

- Containers lay out as a column unless named otherwise
  (`row`, `dock`, `tabs` are rows; `grid` is a grid; `stack`
  overlaps children full-box, paint order = source order).
- `window`/`dialog` get a 40px title bar (title text left,
  controls right in Windows order: vibrant blue
  horizontal line = minimize, violet square outline =
  maximize/unmaximize,
  red ring (just an O, no X, no fill) = close; centres x+w-60/-40/-20, y+20)
  and padded content. `dock` is a 56px centred bar.
  `menu`/`list` are tight columns of `item`s. `scroll` is a
  column that clips (native) / scrolls (web).
- `button` is 36px tall; default is the hover-grey surface,
  `primary` is accent blue, `ghost` is transparent until hover
  (web) / flat (native), `danger` is red.
- Form controls follow the state rule: unchecked
  checkbox/radio is a greyed outline with no fill, checked is
  Vibrant Indigo fill with a white check/dot, disabled is
  surface/hover fill with dim mark and label (button/input/
  toggle/slider/tab/item grey the same way). `checkbox`/
  `radio` are 28px rows (20px box/disc + label, ellipsized);
  `select` is a 36px field at least 180px wide, sized to its
  widest option; `textarea` is 280px × `rows*18+16`px, wraps
  its value (explicit `\n` honoured, overflow ellipsizes the
  last visible line natively and scrolls in HTML), placeholder
  dimmed when the value is empty. `input` likewise paints
  `value=` in text colour over its dim placeholder.
- `spacer` grows by default — `button … spacer label` pins the
  label to the far end with no other props.
- `image "photo.ppm"` (or `image "alt" src="photo.ppm"
  fit=cover`) loads a real image at compile time (below).
  Bare `image` with no source is a placeholder box.
- Icons are a fixed set, unknown name is a compile error:
  `folder file term clock wifi gear search home star plus x
  check trash music image user bell power arrow`.

## Design tokens

Identity colours are Erin's vibrant set (Bright & Cool,
tok-ui-identity Space; adopted 2026-12-18, replacing the
Pluto palette). Three layers: primitives -> semantics ->
components. Same values native + CSS vars; shell is dark by
default, light defined for HTML (`prefers-color-scheme`).

Primitives: Violet `color/violet/500 #8F00FF`, Indigo
`color/indigo/700 #4B0082`, Turquoise `color/turquoise/400
#40E0D0`, Vibrant Blue `color/blue/600 #0339F8`, Vibrant
Indigo `color/indigo/500 #3C40C6`; derived turquoise tints
(dagger, not in Erin's five): muted `#2EB8A8`, deep
`#0E7C72`. Cool grey ramp: 950 `#101014`, 900 `#1A1A21`,
850 `#23232C`, 800 `#2E2E38`, 700 `#3D3D4A`, 600 `#555562`,
500 `#737382`, 400 `#9A9AA8`, 300 `#BEBEC9`, 200 `#D6D6DE`,
100 `#E8E8EE`, 50 `#F4F4F8`, 0 `#FFFFFF`.

State rule (Erin): non-active = greyed outline `#737382`,
no fill; active/selected = Vibrant Indigo `#3C40C6` fill
(white text, both modes; dark fill-only, never dark text/
mark); hover = Violet `#8F00FF` (white text). Secondary:
active muted turquoise `#2EB8A8` dark / deep `#0E7C72`
light (tab underline, focus ring), hover Turquoise
`#40E0D0` (dark text on it). Text rule: white on dark
colours, dark `#101014` on light colours (turquoise,
danger/ok/warn), no exceptions. Vibrant Blue `#0339F8` is
light-mode highlight/link-hover + white-text fill; never
dark-mode text/mark (2.66 on near-black). Indigo `#4B0082`
is depth/titlebar fill with white text (12.95), dark island
in light mode too.

| Token | Dark | Light | Use |
|---|---|---|---|
| `--bg` | `#23232C` | `#F4F4F8` | surface/base |
| `--surface` | `#2E2E38` | `#E8E8EE` | surface/raised |
| `--hover` | `#3D3D4A` | `#D6D6DE` | hover surface / default button |
| `--border`/`--outline` | `#737382` | `#737382` | greyed outline, hairlines |
| `--divider` | `#3D3D4A` | `#D6D6DE` | dividers |
| `--deep` | `#101014` | `#FFFFFF` | surface/deep, input bg |
| `--depth` | `#4B0082` | `#4B0082` | window titlebar, white text |
| `--text` | `#FFFFFF` | `#23232C` | primary text |
| `--dim` | `#BEBEC9` | `#555562` | muted text |
| `--accent` | `#3C40C6` | `#3C40C6` | state/active primary fill |
| `--secondary` | `#2EB8A8` | `#0E7C72` | state/active secondary, focus |
| `--purple`/`--hover-purple` | `#8F00FF` | `#8F00FF` | state/hover primary, avatar |
| `--highlight` | `#40E0D0` | `#0339F8` | accent/highlight |
| `--link` | `#40E0D0` | `#0E7C72` | interactive/link |
| `--on-light` | `#101014` | `#101014` | dark text on light colours |
| `--danger` | `#E5484D` | `#E5484D` | destructive/close, dark text |
| `--ok` | `#46A758` | `#46A758` | success, dark text |
| `--warn` | `#E5C07B` | `#E5C07B` | warning, dark text |

Contrast (AA body 4.5): white/base 15.58, white/raised
13.43, muted/base 8.45, white/active-indigo 7.66,
white/hover-violet 5.81, white/depth 12.95,
white/vibrant-blue 7.13, dark/turquoise 11.56,
dark/muted-turquoise 7.72, white/deep-turquoise 5.07,
dark/danger 4.85, dark/ok 6.26, dark/warn 10.99;
light text/base 14.20, light muted/base 6.69,
deep-turquoise/light-base 4.62, vibrant-blue/light-base
6.50. Outline `#737382` on base is 3.34 (border/UI only,
never body text).

Legacy Pluto palette (pre-2026-12-18, documented only):
bg `#2E2E2E`, surface `#383838`, hover `#434343`, border
`#4A4A4A`, divider `#C0C0C0`, accent `#3E88FF`, secondary
`#A1C0EB`, purple `#CF7DFF`. Pluto adoption of the vibrant
set: see PLUTO-PALETTE.md (note only; Pluto tree untouched
until Erin says).

- Spacing: 4px scale — `gap=3` is 12px, `pad=4` is 16px.
- Radius: slightly rounded by default (Erin, 2026-12-21) —
  6 / 8 / 12px (small / controls / panels+menus), dock 16px,
  one scale (`R_SMALL`/`R_CONTROL`/`R_PANEL`/`R_DOCK`) in
  native paint and HTML CSS alike; table rows and selected
  cells inset so no square corner pokes past a rounded
  border. Pills and avatars are fully round. The main
  window/dialog curve is 12px (`R_WINDOW`), floating or
  maximized (viewport-filling, HTML class `max`) alike.
  A maximized window paints inset 2px so the whole
  outline loop sits inside the frame, and the grey
  outline is re-stroked after the titlebar and children
  paint (HTML: 2px margin + inset box-shadow), so
  neither the viewport edge nor square content clips or
  overpaints the curve (Erin, 2026-12-21).
- Type: **Tok Mono** (Erin, 2026-12-16: "use our font
  everywhere"), designed in RustyIDE (`docs/TOK-FONT.md`,
  pushed c2360ec): stroke polylines on a 10×20 cell, every
  confusable pair deliberately unlike (dotted `0`, flag+base
  `1`, hooked `l`, barred `I`, broken `|`, open `r`). Native
  rasterizer paints its bitmaps (`font.tok`, generated by
  `gen_font.py` from the ported stroke source); HTML/CSS names
  `"Tok Mono"` first in the stack (`"Tok Mono", ui-monospace,
  SFMono-Regular, Menlo, Consolas, monospace`) at 14px base,
  18px heading, 12px small — no webfont is embedded, because
  Tok Mono is not a TTF/OTF yet (stroke data + tested bitmap
  rasterizer today; outline/TTF is the RustyIDE-side path), so
  browsers without it installed fall back to system mono.
  Mono is deliberate: it is the Tok/rustos voice, and it makes
  text measure identical in the browser and on hardware.

### Text measure (honest approximation)

Layout measures text as monospace: 12px advance per character at
base size (Tok Mono bitmap 10×20px in a 12px advance), 18px
advance for `heading` (bitmap 15×30px). Advance and line steps
(18px label / 26px heading) are unchanged from the old 5×7 font,
so layout, wrap and ellipsis measure exactly as before; only
the glyphs and their centred vertical offset changed. Coverage
is printable ASCII; any other byte paints a visible placeholder
(hollow box + diagonal), except U+25CF `●`, the identity dot,
which paints as a filled circle (measure stays byte-based, so
it still advances three cells). The
browser side uses a real monospace font at 14px, whose advance is
close to but not exactly 12px, so a text-heavy row may differ by
a few pixels between outputs. Boxes, gaps, and alignment match;
glyphs do not pretend to.

## Layout rules

A small flex/grid engine in Tok, run once at compile time for
the native scene (the browser runs the same rules as CSS):

- **Intrinsic size** per primitive (button = text + padding,
  input = 180×36, toggle = label + 48, checkbox/radio =
  label + 28, select = widest option + 44 (min 180×36),
  textarea = 280×(rows*18+16), …); containers measure
  from children + padding + gaps.
- **Row/col**: children get intrinsic (or `w`/`h`) size on the
  main axis; leftover space is shared by `grow` weights, else
  distributed by `justify` (`between` = equal extra gaps).
  Cross axis: `align` (default `stretch` for row/col, `center`
  for dock/tabs).
- **Grid**: `cols` equal tracks, rows sized to their tallest
  child, `gap` between tracks and rows.
- **Text wrap**: `label`/`heading` wrap by default; controls
  (button/tab/item/badge/toggle/input, window title) are
  single-line. `wrap`/`nowrap` flags override either way.
  Wrapping is word wrap at the laid-out width with monospace
  measure, explicit `\n` honoured, words longer than the line
  break mid-word, multi-line height feeds layout (parents
  grow). `align=start|center|end` on the text node aligns each
  line. Intrinsic wrap width is capped at 42 chars (label) /
  28 (heading) so a long paragraph does not claim the whole
  row; `grow`/stretch expands past the cap. HTML emits the
  same pre-broken lines (one block span per line), so line
  breaks match the native scene exactly at the compiled
  viewport; at other viewport sizes CSS reflows best-effort.
- **Shrink + ellipsis**: when children do not fit, they shrink
  proportional to `shrink` weight × shrinkable amount above
  their minimum (wrap text reflows first, weight 16; images
  without fixed `w`, input/slider/progress weight 4; containers
  inherit their most flexible child's weight; `shrink=0` is
  rigid). Minimums: wrap text one char/line, nowrap text a
  visible `...`, controls their chrome + `...`. Single-line
  text that still does not fit ellipsizes with `...` (three
  dots — the bitmap font has no … glyph); wrapped text cut
  off by a fixed/shrunk height ellipsizes its last visible
  line. If even minimums do not fit, everything shrinks
  toward zero and clips: overflow never paints outside its
  box (leaves clip to their box, shrunk containers clip their
  children, `scroll` clips as before). The slider knob is the
  one deliberate exception (it rides the track edge).
- Root fills the viewport (`--w`/`--h`, default 960×640).

## Output formats

### HTML + CSS

One self-contained page: `<style>` with the tokens as custom
properties plus one class per primitive, then semantic HTML
(`button`, `input`, `ul`/`li`, `h2`, …) with inline styles only
where a prop deviates from the primitive default. Icons are
inline SVG (stroke `currentColor`). `id=` and `data-kind`
attributes are emitted for later tok-js binding. Form controls
are real form elements: checkbox/radio/toggle are a `<label>`
wrapping a visually-hidden native `<input>` (`type=checkbox`,
`role=switch` + `aria-checked` for toggle; `for`/`id` when
`id=` is given, `name`/`value`/`checked`/`disabled` carried),
with the visible box/track driven by `:checked` and a
turquoise `:focus-visible` ring, so clicking and keyboard
work in a browser with no JS. `select` is `<select>` +
`<option value selected disabled>` with `aria-label` from its
positional label; `textarea`/`input` carry `name`, `rows`,
`placeholder`, `aria-label` (from the placeholder) and value
content, escaped so a value cannot break out of the element.
Slider/progress carry `role=slider`/`progressbar` +
`aria-valuenow`; disabled items/tabs carry `aria-disabled` /
`disabled`.

### Native scene (JSON display list)

```json
{"viewport":[960,640],"ops":[
  {"op":"rect","x":0,"y":0,"w":960,"h":640,"fill":"#23232C","r":0},
  {"op":"text","x":24,"y":18,"text":"Files","color":"#FFFFFF","scale":2},
  {"op":"icon","x":16,"y":580,"w":20,"h":20,"icon":"folder","color":"#FFFFFF"}
]}
```

Ops: `rect` (fill + corner radius `r`), `text` (one op per
wrapped/ellipsized line, bitmap scale), `icon`, `line`,
`circle`, `ring` (spinner), `border` (fill + border colour +
`width` + `r`; `fill:"transparent"` for an outline over an
image), `image` (`fit`, `src`, natural `iw`/`ih`). Paint order
is op order. Ops that paint outside their clip carry a `clip`
box. Ops from a node with `id=` carry that `id`. The scene is
the layout-level view; hosts paint the draw list below, not
the scene.

### Images

Decoded in Tok at compile time: PPM `P6`/`P3` (opaque) and
PAM `P7` with `DEPTH 3`/`4` (alpha kept), `MAXVAL` 1–255
(samples scaled to 255), `#` comments in PPM headers. Source
paths resolve relative to the .tui file, then the cwd.
Missing or corrupt files are line-numbered compile errors,
never a silent placeholder. Intrinsic size is the natural
size (capped at 480px wide); `w=` alone or `h=` alone keeps
aspect, stretch/grow width re-derives height from aspect.
`fit=contain` letterboxes over the surface colour,
`fit=cover` centre-crops, `fit=fill` stretches (`stretch` is
an accepted alias). Corners are rounded (r=8) with a border
ring over the image. Web output embeds the decoded pixels as
a 32-bit BMP data URI (browsers cannot show PPM) with
`object-fit` matching `fit`, so the page stays self-contained.
Caps: 64 images, 1024px per side, 524,288 pixels total across
all images (the compiler output-buffer bound). No PNG/JPEG
decoding — convert to PPM/PAM first.

### Draw list (Stage 2, version 2)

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
| `image_blit` | `img x y w h r sx sy sw sh` | RGBA image `img` src rect scaled into dst rect, rounded corners `r`, nearest-neighbour |

Fit is resolved at lowering time: `image_blit` already
carries the letterboxed/cropped dst+src rects, so hosts only
blit. JSON encoding: `{"format":"tok-ui-draw","version":2,
"viewport":[w,h],"atlas":{...},"images":[{"w":..,"h":..,
"rgba_b64":"..."}],"ops":[...]}` — portable and debuggable;
the demo page `demo-canvas.html` embeds it and replays the
same ops on a browser `<canvas>` (image smoothing off, to
match the reference rasterizer's nearest-neighbour).

**Glyph atlas.** Glyphs (char × scale) are shelf-packed into a
256px-wide alpha atlas: left-to-right into shelves (rows), a
shelf is as tall as its tallest glyph, 1px padding between
glyphs. The atlas travels with the draw list (base64 in JSON,
raw bytes in binary), so hosts never need the font. Today glyph
sizes are 10×20 (scale 2) and 15×30 (scale 3) Tok Mono
bitmaps; the packing mechanism is size-general. Tests assert
all 95 printable glyphs rasterize pairwise-distinct at both
scales, plus the dotted-zero / broken-pipe features.

**Binary encoding (`.tdl`)** — the RustV/bare-metal artifact.
Version 2 header, 20 bytes: magic `TDL`, version `u8` (=2),
viewport w/h `u16le`, atlas w/h `u16le`, op count `u32le`,
image count `u16le`, reserved `u16`. Then atlas alpha bytes
(`w*h`). Then per image: w/h `u16le` + RGBA bytes (`w*h*4`).
Then ops, fixed 32 bytes each, little-endian:

```
 0 kind u8    1 alpha u8    2 r u16     4 x i16    6 y i16
 8 w i16     10 h i16      12 col RGB   15 auxcol RGB
18 aux i16   20 ax u16     22 ay u16    24 auxalpha u8
25 sw u16    27 sh u16     29..31 zero
```

Kind ids in table order (`clip_push`=0 … `image_blit`=8).
Field meanings match the JSON names (`line`: w/h are x2/y2;
`fill_circle`/`ring`: x/y are cx/cy; `border_rect`: col/alpha
are the fill, auxcol/auxalpha the border, aux the width;
`ring`: ax is `partial`; `image_blit`: aux is the image
index, ax/ay are sx/sy, sw/sh at bytes 25/27). Version 1
files (16-byte header, no images) still parse and paint. A
parser must reject bad magic, unsupported version,
out-of-range viewport, oversized images, and truncation with
a clean error — `tokui --paint FILE.tdl` is the reference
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
- **Image blits** sample nearest-neighbour at pixel centres
  (`src = s + (2*dst+1)*s_size/(2*dst_size)`), alpha from the
  pixel × op alpha, rounded-corner coverage from the same SDF
  in the corner bands, clip honoured like every op.
- **Canvas replay** uses the browser's own anti-aliasing
  (`roundRect` paths, tinted atlas `drawImage`), so edge pixels
  differ slightly from the SDF reference. Geometry, colours and
  glyphs are the same ops; pixel-identity is claimed only for
  hosts running this rasterizer (or a future wgpu painter
  implementing the same coverage formula).

### Compositing (shell host mode)

`tokui --composite OUT.tdl --w W --h H --layer PATH@X,Y,W,H
[--layer ...] [--ppm OUT] [--draw OUT.json] [--check]` merges
layer draw lists (v1 or v2, max 16) in argument order —
paint order is z-order — into one v2 list at viewport W×H.
Each layer is offset by (X,Y) (line endpoints too) and wrapped
in `clip_push(X,Y,W,H)`/`clip_pop`, so a component can never
paint outside its region, even with unbalanced internal clips
(rejected). Glyph atlases stack vertically (merged width =
max, height = sum, cap 512×512; glyph `ay` shifted), images
concatenate (image index shifted). Caps are cumulative and
clean errors naming the layer: 131,072 ops incl. clip ops,
64 images, 524,288 image pixels. Every layer is validated
like `--paint`; merged bytes are built and re-parsed in
memory before writing, so errors never leave partial output.
Compile-mode viewport minimum is 16×16 so small component
regions (a 960×56 taskbar) compile. Synthetic chrome items
interleave with layers in argument (paint) order:
`--rect X,Y,W,H,RRGGBB,ALPHA,RADIUS` emits one fill_rect,
`--ring X,Y,W,H,RRGGBB,ALPHA,RADIUS,WIDTH` one border_rect
with transparent fill (caps: 64 items, 48 rects, 16 layers).
The shell host uses them for desktop background, window
shadow strips, focus ring, unfocused title dim and the
snap ghost, so chrome needs no extra component compiles.

## NOT here (honestly)

- The compiler outputs alone have no reactivity; reactivity
  lives in the runtime (below), not in .tui source.
- No animation except the CSS spinner; native spinner is a
  static ring segment.
- Images are PPM/PAM only (no PNG/JPEG decode), nearest-
  neighbour scaling only, and HTML embeds BMP data URIs
  (uncompressed — a large image makes a large page).
- No themes beyond the Pluto tokens; no per-node colour props.
- No responsive breakpoints: the native scene is resolved for
  one viewport; the web page uses the same flex/grid rules and
  reflows, but there is no breakpoint syntax.
- Accessibility is partial: semantic tags + form/ARIA
  attributes on the web side (above), nothing native-side
  (the scene/draw list is paint; hosts own roles/focus). No
  caret/text-editing, select popup, or form submission in the
  compiler — reactivity and input live in the runtime/host.
- No wgpu/GPU painter yet; the CPU rasterizer is the only
  reference painter. No sub-pixel positioning: ops are integer
  pixels, coverage is the only anti-aliasing.
- Caps: 131,072 draw ops, 512 atlas glyphs, atlas 256×512 max,
  64 images / 524,288 image pixels total, 1,024 wrapped lines
  per text node.

## Stage 3/4 / runtime + shell v1 (built, local)

`runtime/` is the component runtime: a Tok host embedding
tok-js, components (.tui structure + .js logic, own state
each) talking to the rust-services hardware layer over its
NDJSON Unix socket, rendering state changes through this
draw list. JS API: `services.call(method, params)` (Promise;
capability denial rejects, never crashes), `services.on`,
`ui.template`/`ui.update`/`ui.render`, `ui.on(id,"click")`,
`ui.onInput`/`ui.onKey`, `ui.setText`/`ui.text`,
`shell.open/focus/close/state/onState/time`,
`setTimeout`/`setInterval` (host-ticked; `--event
advance:MS` + `--clock` are the deterministic test seam).
The host holds the capability token (never exposed to JS;
`--token-env`/`--token-fd` preferred over argv), owns
open/focus/z-order, and the prelude captures the `__tokHost`
bridge and deletes the global. Frames render in-process
through the tokui library (below): compile per changed
component, composite draw lists, paint — no subprocess per
frame (`--shellout` keeps the old path as fallback).
Scripted
`--click`/`--event click:COMP:ID|type:COMP:TEXT|key:COMP:KEY`
injection is the input seam; real seat input feeds the same
`__rtDispatch`. Component imports: `ui.embed("counter.tui",
{key, ...props})` (or a declarative `embed "counter.tui"
key=a label="Apples"` node in template source) instantiates
another component file (.tui + optional sibling .js, fresh
logic scope and state per instance, props via `ui.props`,
`{{prop}}` substitution for logic-free .tui); instance ids
are namespaced (`main--a--inc`) and clicks route to the
owning instance; cycles/missing files render a visible
error panel. See runtime/README.md "Component imports". Shell v1 (`--shell DIR`, 960×640): taskbar
(clock, app indicators, system summary), launcher
(search/filter, icons, image thumb), terminal (real PTY /bin/sh: process.input keystrokes,
ANSI/CR rendering, process.resize on geometry change,
labelled command-at-a-time fallback only if PTY refused),
files panel, sysinfo. Demo:
`python3 runtime/shell/run_demo.py` → `runtime/shell-demo.png`.
See runtime/README.md for checks and measured repaint
medians (sandbox load varies).

Window management (host-owned, runtime/README.md has the
full semantics): every non-taskbar component is a window
with geometry/focus/z-order in the host; pointer seam
`--event pointer:down|move|up|dblclick:X,Y` (viewport px,
topmost-first hit test, minimized never hit) drives title
drag (capture, clamp, pure move recompiles nothing),
8-handle edge resize (min size, re-layout), minimize/
restore/maximize via the right-side title controls
(minimize/maximize/close, above) and taskbar toggle,
edge snap with ghost preview and
drag-unsnap restoring pre-snap geometry, close/reopen.
Body clicks dispatch to the scene control id under the
point. Cursor shape is named in state/scene (with
cursor_x/cursor_y), not painted. Real seat input feeds
the same `rt_pointer` calls.

Live mode (`--live-socket PATH`, runtime/README.md):
rust-shell-host protocol v1 — hello, framed RGBA8 frames
out (cursor name+x/y, focused, component summary), input/
tick/inspect/shutdown in. `inspect` replies `state` with
per-component geometry and dispatchable action ids.
Disconnect reconnects bounded, then exits 3 visibly.
Repeated `--root` = multi-root grants (`ui.roots()`).

Agent door (AGENTIC A1, `--agent-socket PATH`, live only;
runtime/README.md has the protocol): one agent principal,
identity verified against rust-services hello (badge from
real grants, token host-side only, revoke drops the
session). `shell:read` = seq-numbered state snapshot +
diff subscription (windows/actions — declared via
`ui.action`, derived scene ids marked — receipts with
bytes/approx-tokens, visible truncation);
`shell:act[:<comp>]` = attributed dispatch through the
same `__rtDispatch`/`rt_pointer` door (agent cursor,
control flash, badge overlay, host-drawn STOP, human
preemption, rate/budget caps); `shell:window` = WM ops;
`audit:read[:all]` = local hash-chained shell audit
(denials first-class). Until A3 manifests,
`shell:act:terminal` ≈ `process:run` and the UI says so.

Approvals (AGENTIC A2): `request_scope {grants, reason,
ttl_secs?}` forwards `grant.request` to rust-services;
approver connection (`--human-token-env/-fd`,
`agent:approve`) receives `grant.requested` and paints a
host-drawn card (who, exact grants + plain-words/sharp
warnings, agent-labelled reason, Once/15m/1h/Session
default 15m, Deny/Never/Approve; agent cannot click or
dispatch it). Decide via `grant.decide` (server narrows,
no self-approval); `grant.decided` applies live (badge +
expiry countdown, once single-use, expiry event +
re-request, connection stays; Never = standing denial
auto-denied in the request reply; timeout = deny).
`grant.list` agent-door shape matches the server.
Settings → Agents component: principals/live
grants/pending/audit + human one-tap revoke, denials
visible; authority is the session principal until A3.

## Library: tokui in-process (for the rustos host)

Version: `tu_version()` / `tokui_version()` report 0.7.0
(packed 700 = major*10000+minor*100+patch); `VERSION` is
the source of truth. Public API: every `tu_*` function in
tokui.tok; all other symbols are private. Packaging
(install layout, pkg-config, Rust crate, dist tarball):
PACKAGING.md.

`tokui.tok` is a library (no `main`); `tokui_cli.tok` is the
thin CLI wrapper preserving the exact CLI behaviour above.
Two ways to link it:

- **Tok host**: `use "tokui.tok"`, call the `tu_*` API.
- **C / Rust / any host**: `tokc tokui_lib.tok --lib` emits a
  standalone object with its own globals and private 64 MiB
  arena; declarations + full contract in `tokui.h`. This is
  how the component runtime links it (tok-js pools alone are
  ~63 MiB of its arena, so `use` cannot fit there) and how
  the rustos compositor host should: link `tokui_lib.s`,
  call `tokui_init()` once, then `tokui_compile` /
  `tokui_comp_*` / `tokui_paint` per frame. One library
  object per host binary; export wrappers auto-initialise
  globals on first call.

Model: one current component / draw list at a time,
single-threaded. Every compile/composite resets first, so
state never leaks between components or frames; errors are
values, never exit/abort; steady-state rendering allocates
nothing from the arena (600-render long-session test:
arena byte-identical after warm-up, `tokui_arena_used()`).

Tok API (`tu_*`; C ABI mirrors it as `tokui_*`, slices as
ptr+len, outputs as length + `tokui_out_addr()`):

- `tu_compile(src, label, w, h) -> status` — 0 ok, 1 parse/
  image error (`tu_error_line()` valid), 2 layout/lower
  error, 3 bad viewport (16..1920 × 16..1200). `label` names
  the source; image paths resolve relative to it.
  `tu_error()` is the message.
- Outputs fill a shared 8 MiB out buffer, valid only until
  the next output call — copy/write before calling again:
  `tu_scene_json()`, `tu_draw_json()`, `tu_draw_bin()`,
  `tu_html()`, `tu_canvas()`, `tu_ppm()` (after
  `tu_paint()`), `tu_rgba_rows(y0, rows)` — RGBA8 row
  chunk of the painted frame (full 1920x1200 RGBA exceeds
  the out buffer; live hosts stream chunks). Counts: `tu_nodes/scene_ops/draw_ops/
  atlas_glyphs/images/viewport_w/h/tdl_version()`.
- `tu_parse_tdl(data) -> bool` loads a v1/v2 draw list as
  current; `tu_paint()` rasterises the current list.
- Hit-testing: `tu_hit_test(x, y) -> bool` on the component
  from the last successful `tu_compile` (scene/draw/paint
  calls do not disturb it). On true, `tu_hit_id/kind()`,
  `tu_hit_node/control/x/y/w/h/depth()` describe the
  winner until the next hit-test or compile; the id slice
  points into the node pool (not the out buffer, which
  hit-testing never touches), valid until the next compile.
  A miss is false with node -1 and empty id/kind — not an
  error, `tu_error()` untouched. After `tu_parse_tdl` or a
  successful `tu_comp_finish` there is no node tree (a
  `.tdl` carries no ids/kinds), so every point misses.
  Semantics exactly: candidates are nodes with a non-empty
  `id=` whose laid-out box contains the point (half-open
  `[x, x+w) × [y, y+h)`, rounded corners ignored) and
  which survive the effective clip — viewport intersected
  with every clipping ancestor (`scroll` always clips its
  children; any other container only when its content
  overflows its box, the same rule paint uses). Current
  layout shrinks boxes inside their ancestors, so the clip
  term rarely bites today; it is there so a future scroll
  offset cannot make clipped-away nodes hittable. The
  winner is the last candidate in paint order (depth-first:
  parent before children, siblings in source order), so
  the deepest node wins in normal nesting, a later `stack`
  child covers an earlier one, and a later sibling subtree
  wins an overlap even if shallower — that is what is on
  top. Nodes without `id=` never block. Window/dialog
  title controls are synthetic candidates at their window's
  place in paint order: centres `x+w-60/-40/-20`, `y+20`,
  hit box `|dx| ≤ 10`, `|dy| ≤ 11` (the runtime host's
  geometry); `tu_hit_control()` is 1 minimize / 2 maximize
  / 3 close (0 = not a control), reporting the window node
  and id (possibly empty), kind `window`/`dialog`, and the
  control hit box as x/y/w/h. C ABI mirrors as
  `tokui_hit_test` + `tokui_hit_*_addr/len` etc.; Rust as
  `Tokui::hit_test -> Option<Hit>`.
- Focus order: `tu_focus_count()`, `tu_focus_id/kind/
  node(i)` (out of range: `""` / -1) — focusable kinds
  (button, input, toggle, slider, tab, item) with an `id=`
  and a non-empty visible box (box ∩ effective clip), in
  source order. Each call is one O(nodes) walk, allocates
  nothing. The host owns the current-focus index: next is
  `(cur+1) % count`. C: `tokui_focus_*`; Rust:
  `Tokui::focusables -> Vec<FocusTarget>`.
- In-memory composite: `tu_comp_begin(w,h)`, then items in
  paint order — `tu_comp_region(x,y,w,h)` sets the pending
  region, `tu_comp_layer(label, data)` copies layer bytes
  into staging (caller buffer reusable immediately; staging
  overlays the framebuffer, next paint overwrites it),
  `tu_comp_rect(kind, col, alpha, radius, width)` (1 fill,
  2 ring). `tu_comp_finish()` validates everything before
  emitting; on false `tu_comp_error()` +
  `tu_comp_error_label()` say why and nothing was emitted;
  on true `tu_out()` is the merged `.tdl` and the merged
  list is current. Caps: 16 layers, 64 items, 48 rects,
  9,216,000 total staged layer bytes, cumulative op/image/
  atlas caps as CLI composite.
- Component store (hosts with no arena room): 8 slots in
  the library arena, scene cap 65,536 / draw list cap
  524,288 bytes. `tu_stage_scene_from_out(n)` +
  `tu_commit_staged(slot, scenelen, tdllen)` store both
  atomically (cap failure keeps the last good pair);
  `tu_stored_scene/tdl(slot)`, `tu_comp_layer_stored(slot,
  label)` composites a stored list.

Caps overall: 8,192 components, 32,768 scene ops, 131,072
draw ops, 64 images / 524,288 px; coordinates are i16 on
the wire, so source paint and `.tdl` paint agree exactly.
Draw ops are stored as 32-byte wire records and the
framebuffer packs 2 px/i64, keeping library globals
~35 MiB of its arena.

Still NOT here: real input devices / scanout (rustos
host side; live mode proven vs its mock scanout), Pluto
host, component imports/reuse, wgpu painter, cursor
sprite (host composites it), alternate-screen terminal.

## Platform hosts (stage 1: Linux, Windows, macOS, Android, iOS)

`hosts/tokui_host.h` is the host contract: the host owns the
window and event loop, the app paints RGBA8 frames on demand
and receives platform-neutral events (resize+scale, pointer,
scroll, key, committed UTF-32 text, touch, focus, quit),
plus UTF-8 clipboard and named cursors. One host linked per
binary; single thread; errors are codes.

Hosts: Linux/Wayland (`hosts/linux_wayland.c`, wl_shm,
generalised from gist-browser's proven shim; clipboard/cursor/
scale/key-repeat stage 2), Windows (`hosts/windows_win32.c`,
StretchDIBits, CF_UNICODETEXT), macOS (`hosts/macos_cocoa.m`,
CGImage/NSView, NSPasteboard, Retina scale), Android
(`hosts/android_ndk.c`, pure-C NativeActivity, ANativeWindow
RGBA_8888 blit, multi-touch, hardware keys BACK=Escape,
clipboard via JNI; soft-keyboard text/cursor stage 2),
iPhone/iPadOS (`hosts/ios_uikit.m`, UIKit, CGImage/UIView
blit, touch/Pencil + iPad indirect pointer, hardware keys
via UIPress HID usages, committed text via UIKeyInput,
safe-area/keyboard insets, UIPasteboard; cursor/scroll/
UIScene stage 2; host provides `main()`, app provides
`tokui_ios_entry()`, `tokui_host_run` returns and quit only
delivers the QUIT event).
`hosts/host_demo.c`
is the same .tui app on every host. Key translation tables are
pure header functions, unit-tested
(`hosts/tests/host_contract_test.c`).

`tokui_i64` is `int64_t` (Windows LLP64 `long` is 32-bit;
addresses cross the ABI). Windows/macOS compile proof is CI
(`hosts/ci/hosts.yml.draft`, workflow files need a web-UI or
proper-git install). Android proof so far is a fake-NDK
sandbox harness (`hosts/tests/run_android_fake.sh`), not a
real NDK compile or device run. iOS proof so far is a
stub-UIKit-header syntax check
(`hosts/tests/run_ios_fake.sh`), not an Xcode compile,
signing, or device run. Full detail: `hosts/README.md`.

## Round 2 additions (0.5.0)

- Kinds 35-41: table, cell, tree, tnode, tooltip,
  contextmenu, sep (41 primitives). Flags: open/head
  (table/tree), hover/pressed/focused. Flag bits:
  open 1024, head 2048, hover 4096, pressed 8192,
  focused 16384.
- Props: aria=/role= (HTML semantics override),
  hide-under=/hide-over= (px breakpoints), fg=/bg=#RRGGBB,
  phase= (spinner degrees), y= (scroll offset px),
  row-h= (vlist row height 8..256).
- Animation is a pure function of host ms: tu_set_time(ms)
  patches spinner/indeterminate-progress ops in place, no
  re-parse. Spinner 800ms/turn; draw-list partial=1000+deg
  (legacy partial=1 still paints). Bare progress is
  indeterminate (1200ms ping-pong segment, aux marker 777);
  progress with a value is determinate and time-invariant.
- Scroll: scroll/list-virtual/list-with-y clamp y to
  [0, content-viewport], 12px gutter, proportional thumb;
  vlist arranges/emits only viewport rows (parse still sees
  all, cap 8192 nodes), HTML uses spacer rows.
  tu_scroll_to re-runs layout+scene+draw without re-parse.
- CPU raster remains the reference painter (honest
  fallback); a GPU host paints the same draw ops.

## Round 3 additions (0.7.0)

- Kind 42: `split` (42 primitives). Exactly two children,
  `ratio=5..95` (default 50) is the first pane's share of
  the axis less the 8px handle, `dir=row|col` (default
  row). Handle: hover-grey track, Turquoise grip dots,
  Violet hover / Indigo pressed. HTML: flex panes + a
  `role=separator` handle (aria-valuenow=ratio) with
  pointer drag and arrow-key resize in the page script.
  Host: `tu_split_ratio/set/dir/handle(id)`.
- Caret/selection: `caret=N`, `sel-start=N sel-end=M`
  (pair, `0 <= start <= end <= len(value)`) on
  input/textarea only, byte indices into `value=`.
  Native: Vibrant Indigo selection rect(s) behind the
  text (per wrapped line in textarea), 2px Turquoise
  caret blinking 530ms on/off on the animation clock
  (t=0 visible). HTML: `data-caret/data-sel-*` +
  `setSelectionRange` (focus only with the `focused`
  flag), Turquoise `caret-color`, Indigo `::selection`.
  Host: `tu_caret_set/caret/sel_start/sel_end/caret_at`
  (click point -> index, 12px glyphs / 18px lines,
  textarea wrap-aware). No IME/clipboard yet.
- Triggered context menu: `contextmenu for=<id>` is an
  overlay — hidden and reserving no layout space until
  `open` in source or `tu_contextmenu_show(id, x, y)`
  (natural size, clamped into the viewport, paints/hits/
  focuses over siblings; `tu_contextmenu_hide/open`).
  HTML: `hidden` + fixed positioning, right-click on the
  `for=` target opens at the cursor, click/Escape/item
  closes, one open at a time. Without `for=` the Round 2
  static always-visible form is unchanged. `for=` must
  name an id in the same file (compile error otherwise).
- Tooltip delay: `tooltip "hint" delay=ms { child }`
  (0..5000). The bubble waits for hover/focus plus the
  delay; its layout space stays reserved either way.
  HTML uses a `--t-tip-delay` transition delay. Native
  timing is host-driven: `tu_hover_begin(id)` stamps the
  `tu_set_time` clock, `tu_hover_end(id)` clears,
  `tu_tooltip_visible(id)` reads -1/0/1; a `hover`/
  `focused` flag in source asserts already-hovering.
  Without `delay=` the Round 2 static bubble is unchanged.
- Scroll input APIs over `tu_scroll_to`:
  `tu_scroll_by/wheel` (54px/notch)`/page` (viewport less
  a line)`/drag` (touch dy, content follows finger), all
  returning the new clamped offset; scrollbar thumb
  geometry exactly as painted (`tu_scroll_thumb_y/h`,
  `tu_scroll_to_thumb(id, pointer_y)`). Momentum stays
  the host's. `tu_set_time` rebuilds scene+draw when a
  caret or delayed tooltip is present (blink/delay are
  scene-level); otherwise it keeps the in-place patch.
- Tree/table host APIs: `tu_tree_toggle(id)` (new state
  or -1) / `tu_tree_set(id, open)`; `tu_table_sort(id,
  col, desc)` — stable, head rows stay, plain-integer
  cells compare numerically, else bytewise, missing cell
  first. No colspan/rowspan yet.
- Every Round 3 `tu_*` is mirrored as `tokui_*` in the
  C ABI (tokui.h) and as a `Tokui::` method in the Rust
  crate. Unknown/wrong-kind id is -1/false/None, never
  an error; mutating calls re-layout the current tree.

## Drag-and-drop additions (0.7.0)

Any node may carry `draggable` and/or `dropzone` (both
need `id=`; a node may be both, e.g. a reorderable list
item). Payload: `drag-type=` (default `text/plain`) and
`drag-data=` (default the id). A dropzone may filter
with `accept=<type>`; unset accepts every type.
`dragging` / `drop-over` are static state flags.
Native paint: Turquoise grip dots on draggables, muted
Turquoise outline on dropzones, Turquoise 2px outline
when drop-over, Violet outline on the dragging source,
and a live ghost panel following the pointer during a
session. Draggable/dropzone nodes join the focus order.

Host session (Tok `tu_drag_*`, C `tokui_drag_*`, Rust
`drag_*`): `begin(id,x,y)` / `begin_at(x,y)`,
`move(x,y)` -> 1 over an accepting zone / 0 none / -1
no session, `drop()`, `cancel()`, source/target/type/
data getters, `insert_index()`, and
`apply_reorder()` which moves the source node in the
tree (sibling before/after by pointer midpoint, append
into a container zone) and relayouts. The source
itself, zones inside its subtree, disabled zones, and
unaccepted types never target. Last completed drop is
readable via `tu_drop_*` until the next begin/compile.

HTML: `draggable="true"`, `data-drag-type/data`,
`data-dropzone/accept`, `aria-grabbed/dropeffect`,
grab cursor, drop-over highlight. HTML5 drag plus
keyboard pick-up (Space/Enter on a draggable, then
Space/Enter on a dropzone, Escape cancels). A drop
moves the DOM node (sibling reorder / append) and
fires a bubbling `tokui-drop` CustomEvent with
`{source,target,type,data}`. Example
`examples/drag.tui`. Honest partials: single payload
type per node (no multi-format clipboard payloads), no
OS-level file drag-in (hosts map that to a session),
no auto-scroll while dragging, ghost is a labelled
panel not a live snapshot of the source subtree.
