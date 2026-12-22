# ● tok-ui

Version **0.40.0** — reusable library packaging: CLI,
`libtokui` (C ABI), Tok module, safe Rust crate
(`crates/tokui`), install layout + source tarball.

A small, opinionated UI framework written in Tok, for the web AND
for rustos. Grid/flex/Tailwind/Bootstrap-style, but ours: fast,
simple, token-lean. Stage 1: structure + style + layout.
Stage 2: a formal draw list + CPU rasterizer. Stage 3: text
wrap/shrink + real images. Stage 4: component runtime +
shell with window management, rendering in-process through
the tokui library. Identity colours are Erin's vibrant set
(2026-12-18, Bright & Cool): Violet #8F00FF, Indigo #4B0082,
Turquoise #40E0D0, Vibrant Blue #0339F8, Vibrant Indigo
#3C40C6 over cool greys (#101014..#FFFFFF); active =
Vibrant Indigo fill, hover = Violet, focus/secondary =
muted turquoise #2EB8A8, titlebar depth = Indigo. Window
title controls sit right, Windows order: vibrant blue
line = minimize, violet square outline = maximize, red ring
(just an O, no X, no fill) = close.

One source file compiles at build time to:

- **HTML + CSS** for the browser (semantic HTML, one stylesheet,
  vibrant identity as CSS custom properties, dark + light)
- **A native scene** (JSON, layout resolved) for rustos/Pluto
- **A draw list** (JSON + compact binary `.tdl`): paint-only ops
  — `clip_push/pop`, `fill_rect`, `border_rect`, `glyph_blit`
  (shelf-packed glyph atlas travels with the list), `line`,
  `fill_circle`, `ring`, `image_blit` (RGBA pixels travel with
  the list, draw list v2; v1 files still paint) — that browser
  canvas, Pluto, the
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

42 primitives (row/col/grid/stack/split, panel/card/window/dock/menu/
dialog/tabs, button/label/input/toggle/slider/progress/badge/
icon/image/checkbox/radio/select/textarea, list/item,
heading/avatar/spinner/toast, table/cell/tree/tnode/tooltip/
contextmenu/sep), a 4px
spacing scale, vibrant identity tokens, Tok Mono type (our own
font, from RustyIDE; HTML names it first in the mono stack, no
webfont yet — it is stroke data + bitmaps, not a TTF) so text
measures the same in both outputs. Full design in
[SPEC.md](SPEC.md).

## Install / quickstart

```sh
bash build.sh install          # -> ~/.local (or: install PREFIX)
~/.local/bin/tokui --version   # tokui 0.40.0
~/.local/bin/tokui examples/hello.tui --html hello.html --ppm hello.ppm --w 480 --h 320
cc examples/hello.c -o hello \
  $(PKG_CONFIG_PATH=~/.local/lib/pkgconfig pkg-config --cflags --libs tokui)
```

Embedding per audience (Tok / C / Rust / JS component /
agent): [examples/README.md](examples/README.md).
Packaging, layout, seams: [PACKAGING.md](PACKAGING.md).
History: [CHANGELOG.md](CHANGELOG.md).

## Build and run (source tree)

```sh
bash build.sh         # CLI + libtokui.a/.so + demo (needs ../tok-lang)
./tokui demo.tui --html demo.html --scene demo.json --ppm demo.ppm --w 960 --h 640
python3 tests/run_tests.py
```

`tokui FILE.tui [--html OUT] [--scene OUT] [--ppm OUT]
[--w N] [--h N] [--check]` — compile errors are
`tokui: FILE: line N: MESSAGE`, exit 1.

Form widgets: `checkbox "Label" on`, `radio "Label" sel
name=group`, `select "Label" { item "Dark" sel item "Light" }`,
`textarea "Placeholder" rows=4 value="..."`, plus `disabled`
on any control and `name=`/`value=`/`placeholder=` props.
HTML emits real labelled form elements (`:checked`-driven
boxes, `<select>`/`<option>`, switch toggle); native paints
the same states (greyed outline unchecked, Vibrant Indigo
checked, dim disabled). See `examples/form.tui`.

Text: `label`/`heading` wrap by default (`wrap`/`nowrap`
flags override), controls ellipsize with a visible `...`,
children shrink proportionally (`shrink=0` rigid) instead of
overflowing. Images: `image "photo.jpg" fit=cover` decodes
PNG (pure Tok: inflate, filters, Adam7, palette/tRNS,
1/2/4/8/16-bit), GIF87a/89a (pure Tok LZW, interlace,
transparency/disposal, NETSCAPE loop; the frame at
`--time`/`tu_set_time` composites at decode, Round 23),
APNG (acTL/fcTL/fdAT, SOURCE/OVER blend, dispose
0/1/2, poster frame, same clock seam, Round 25),
JPEG baseline + progressive (pure Tok:
Huffman, integer IDCT, 4:4:4/4:2:2/4:2:0/grey, restart
markers, Adobe CMYK/YCCK, EXIF/eXIf orientation
honoured at decode), PPM
(P6/P3) / PAM (P7, alpha) in Tok at
compile time; `scale=bilinear` is the default filter
(area-averages on downscale, Round 22),
`scale=nearest` is the pixel-art opt-in; HTML embeds a BMP
data URI with matching `object-fit` + `image-rendering`.
Colour converts to sRGB at decode (Round 26
gAMA/cHRM/sRGB chunks; Round 27 ICC matrix profiles
applied, kind 4). GIF/APNG advance live on
`tu_set_time` after one compile (Round 28).
Missing or corrupt image files are line-numbered compile
errors.

Demo: [demo.tui](demo.tui) → [demo.html](demo.html) +
[demo.json](demo.json) + [demo.png](demo.png) (native render,
48 components, 84 scene ops, 554 draw ops, 1 image; the demo
image is generated by `make_demo_image.py`, no binary asset).
Bench (sandbox): 1,102-component tree compiles to a scene in
~6.3 ms average (20 runs, startup included); demo paint
~7.5 ms/frame at 960×640.

Round 2 (0.5.0): `table { row head { cell } row
{ cell } }` (semantic HTML table, Indigo header, zebra),
`tree { tnode "src" open { tnode "main.tok" sel } }`
(closed hides subtree everywhere), `tooltip "hint" { button }`
(HTML hover/focus bubble; native bubble always painted above,
space reserved), `contextmenu { item sep item disabled }`.
Accessibility: roles/aria across HTML, `aria=`/`role=` props,
roving tab tabindex, `focused` flag paints the native
turquoise focus ring, `tu_focus_next/prev/index_of_id`
(Tok/C/Rust). Responsive/colour: `hide-under=600`/
`hide-over=900`, `fg=#RRGGBB`/`bg=#RRGGBB`. Animation:
`tu_set_time(ms)` clock (CLI `--time MS`) drives the native
spinner (800ms/turn, `phase=` offset) and indeterminate
`progress` (bare progress now slides; determinate unchanged);
`hover`/`pressed` flags paint Violet/Vibrant Indigo native +
HTML classes, 120ms CSS transitions, reduced-motion media
query. Scroll: `scroll h=200 y=60 id=feed { ... }` with native
scrollbar + clip-correct hit-test/focus, `vlist h=250
row-h=25 y=12500 { item ... }` virtualised (1000 items ->
13 scene ops; HTML spacer rows), `tu_scroll_max/y/content/to`
(Tok/C/Rust). Examples: `examples/round2.tui` (all of it,
`round2.png`), `data.tui`, `a11y.tui`, `states.tui`,
`scroll.tui`.

Round 3 (0.6.0): `split ratio=32 dir=row|col { a b }`
(draggable separator handle), `caret=`/`sel-start=`/
`sel-end=` on input/textarea (Indigo selection, blinking
Turquoise caret), `contextmenu for=<id>` (hidden overlay,
right-click trigger), `tooltip delay=ms` (hover timing),
wheel/touch/page scroll + thumb-drag APIs, tree toggle,
split ratio and stable table sort host APIs — all in
Tok/C/Rust. Example: `examples/round3.tui` (`round3.png`).

Round 4 (0.8.0): table `cell colspan=N`, momentum
scroll (`tu_scroll_fling` + per-frame `tu_scroll_tick`),
clipboard buffer + `tu_edit_copy/cut/paste/insert/
backspace`, IME composition seam (`tu_ime_*`, Turquoise
underlined preview) — Tok/C/Rust, HTML events.
Example: `examples/round4.tui` (`round4.png`).

Round 5 (0.9.0): PNG decode in pure Tok (CRC + inflate +
filters + Adam7; grey/RGB/palette/grey+alpha/RGBA at
1/2/4/8/16-bit, tRNS) and bilinear image scaling
(`scale=bilinear` default, `scale=nearest` opt-in;
premultiplied, scene/draw/`.tdl` byte 29/HTML/canvas
parity, legacy `.tdl` still nearest). Image table queries
`tu_image_w/h/alpha` — Tok/C/Rust. Example:
`examples/round5.tui` (`round5.png`; generate the art
with `examples/make_round5_image.py`).

Round 6 (0.10.0): table `cell rowspan=N` (occupancy
placement reserves the column in following rows, spanned
box/paint/sort-group/HTML `rowspan=`, overflow and
head/body-crossing are line-numbered errors) and a wgpu
GPU painter subset in `crates/tokui-wgpu` (same draw list,
SDF coverage in shader, adapter logged by name, loud CPU
fallback when no adapter; scope/proof-owed in
`docs/wgpu-painter.md`). Example: `examples/round6.tui`
(`round6.png`).

Round 7 (0.11.0): wgpu painter scale/offset + composite
regions — `Transform` (uniform scale 0.05..16 + origin,
validated, never approximated), `paint_at(clear=false)`
for shell layers, `render_layers`, transformed/clamped
scissor clips, SDF AA fringe scaled to one target pixel,
instance buffer cached in `prepare`. Example:
`examples/round7.tui` (chrome-shaped layer) +
`paint_tdl IN OUT 2 10 10`.

Round 8 (0.12.0): overscroll bounce — drag/fling past a
scroll bound rubber-bands at 1/3 rate (cap 24..72px),
`tu_scroll_release` + tick springs back, clamped offset
never leaves [0, max]; `tu_scroll_overscroll` Tok/C/Rust.
Example: `examples/round8.tui` (`round8.png`).

Round 9 (0.13.0): wgpu texture caching + dirty-rect
repaint — atlas/images cached by content hash across
`prepare` (LRU 64 / 32 MiB, `cache_stats()`), and
`paint_dirty` repaints only dirty rects of a retained
frame (scissored clear + repaint, batches outside draw
nothing; overlapping rects are an error). Example:
`examples/round9.tui` (`round9.png`).

Round 10 (0.14.0): embedded focus / slots / unmount
(runtime) — click-to-focus instances with typed input
routing + Tab cycling, `children`/`slots` projection
(slot ids stay the parent's), and `instance.unmount()`
(hooks children-first, timers cleared, routing dropped,
re-embed is fresh). Demo `runtime/demo/focus-demo.js`;
example `examples/round10.tui` (`round10.png`).

Round 11 (0.15.0): JPEG decode, pure Tok, no deps —
baseline DCT/Huffman (SOF0/SOF1), fixed-point integer
IDCT, any sampling 1..4/axis with nearest chroma
upsampling, grey/YCbCr/RGB/Adobe CMYK-YCCK, restart
markers, interleaved + single-component scans. Same
image pool as PNG, so fit/scale/draw-list/HTML/wgpu are
unchanged. Example: `examples/round11.tui`
(`round11.png`, art by stdlib-only
`make_round11_image.py`).

Round 12 (0.16.0): draw-list auto-diff dirty tracking
(tokui-wgpu) — `diff_dirty(old, new)` returns disjoint
dirty rects for `paint_dirty`; identical frames diff
empty, clip/atlas/image changes dirty their users,
scattered dust collapses to a full repaint. Hosts stop
hand-tracking changes. Example: `examples/round12.tui`
(`round12.png`).

Round 13 (0.17.0): CPU region repaint — the Tok CPU
painter takes the same dirty rects as wgpu
`paint_dirty`: `tu_dirty_add` + `tu_paint_dirty`
(C `tokui_paint_dirty`, Rust `Tokui::paint_dirty`)
clears each rect to transparent and replays only
intersecting ops scissored to clip ∩ dirty, outside
pixels untouched. Exact-cover coalescing; overlap is
an error with nothing painted; empty is a no-op.
Example: `examples/round13.tui` (`round13.png`).

Round 14 (0.18.0): declarative children-block syntax
(runtime) — an embed node carries slot content inline:
`embed "card.tui" key=card { slot header { ... }
label "default" slot footer { ... } }`. Top-level
content is the default slot, `slot name { ... }` named
slots; slot ids stay the parent's, nested embeds work
inside the block, unclosed block is a visible error
panel. No more JS string props for static children.
Demo `runtime/demo/children-demo.js` + `card.tui`;
example `examples/round14.tui` (`round14.png`).

Round 15 (0.19.0): scoped slots (runtime) — a child
passes data back into the parent's slot content, once
per occurrence: `ui.slot("row", fallback, {item, index})`
in the child, `{{item}}` / `{{index}}` / `{{owner.name}}`
placeholders in the parent's children/slots source or
children block (escaped in strings, raw token outside,
unknown names stay visible; per-occurrence fallback).
Lists splice one slot per row; slot ids (even scoped
`id=pick-{{index}}`) stay the parent's. Demo
`runtime/demo/scoped-demo.js` + `rows.{tui,js}`;
example `examples/round15.tui` (`round15.png`).

Round 16 (0.20.0): progressive JPEG decode, pure Tok —
SOF2 spectral-selection + successive-approximation
scans (DC first/refine, AC first/refine with EOBRUN
and correction bits, restart markers per scan, grey /
4:4:4 / 4:2:2 / 4:2:0 / CMYK), coefficients in i32
planes, IDCT once at EOI. Same image pool as PNG/
baseline JPEG. Example `examples/round16.tui`
(`round16.png`, art by `make_round16_image.py`).

Round 17 (0.21.0): browser chrome prototype seam —
tok-ui demo only, NOT Pluto (the real Pluto bookmark
dock stays mockup-only until Erin says otherwise).
Host owns tabs/bookmarks/page/loading; chrome
(`runtime/demo/chrome.{tui,js}`) is a pure view
emitting intents, host answers via `setProps`.
Horizontal tabs, address draft editing, vertical
icon-only bookmark dock with edit mode, loading
line, page slot. Contract `docs/chrome-seam.md`;
host simulation `runtime/demo/chrome-demo.js`;
example `examples/round17.tui` (`round17.png`).

Round 18 (0.22.0): real-host proof prep — one script
+ checklist per owed proof in `hosts/proof/` (HD 4600
GPU adapter-by-name, macOS, Windows, Android NDK,
iOS SDK), honest blockers, verdict last lines.
Example `examples/round18.tui` (`round18.png`).

Round 19 (0.23.0): `rowspan=0`, the HTML span-to-end
form — a cell covers every remaining row of its
contiguous head/body section (head span stops at the
body), HTML emits `rowspan="0"` as authored, and table
sort pins a rowspan=0 body group last (it spans to the
end by definition). Example `examples/round19.tui`
(`round19.png`).

Round 20 (0.24.0): EXIF orientation honoured at JPEG
decode — APP1 TIFF IFD0 tag 0x0112, values 1..8, both
byte orders; pixels land in the pool already rotated/
flipped and the image size is the displayed size
(swapped for 5..8), so phone photos land upright with
no host logic. Malformed/out-of-range EXIF is ignored,
never an error. Example `examples/round20.tui`
(`round20.png`, art by `make_round20_image.py`).

Round 21 (0.25.0): PNG `eXIf` orientation — the bare
TIFF payload before IDAT, read by the same shared
parser as JPEG EXIF, same displayed-order pool write
and ignored-if-malformed/late/second rules. Example
`examples/round21.tui` (`round21.png`, art by
`make_round21_image.py`: stored 96x64, shown 64x96).

Round 22 (0.26.0): area-average downscale — bilinear
integrates each dst pixel's exact src footprint
(fractional edge weights, premultiplied, crop-clamped;
an upscale axis keeps its bilinear taps), so photo
thumbnails stop aliasing. Nearest and 1:1/upscale are
byte-identical. The wgpu painter binds a CPU-generated
mip chain for bilinear (nearest stays base-level
exact); no adapter still fails loudly into the CPU
painter. Example `examples/round22.tui`
(`round22.png`, art by `make_round22_image.py`).

Round 23 (0.27.0): GIF decode in pure Tok — LZW
(dictionary growth to 12-bit, clear codes), global/
local palettes, interlace, graphic-control
transparency and disposal 0–3, NETSCAPE2.0 loop
count. Animation is a pure function of the host
clock: the frame covering `--time MS` (CLI) /
`tu_time()` at compile time is composited onto the
logical-screen canvas, delay 0/1cs clamps to 100ms
(browser rule), infinite loops wrap, finite loops
hold the last frame. `tu_image_frames/duration/loop`
(Tok/C/Rust `image_animation`) report the totals.
Example `examples/round23.tui` (`round23.png`, art by
`make_round23_image.py`: 4 frames x 250ms).

Round 24 (0.28.0): accessibility tree export — the
native counterpart of the HTML ARIA output.
`tu_a11y_json()` (Tok/C/Rust `a11y_json`, CLI
`--a11y OUT.json`) emits `tok-ui-a11y` v1 JSON:
role/name/id/bounds/states/children per visible node
(role=/aria= honoured, checked/selected/expanded/
disabled, slider/progress values, table cell
row/col/spans, heading level 2). Decorative spacers
and unlabelled icons are omitted; hidden-at-width
nodes, closed-tree subtrees and unopened triggered
menus are pruned. Example `examples/round24.tui`
(`round24.png` + `round24-a11y.json`).

Round 25 (0.29.0): APNG animation on the Round 23
clock seam — acTL/fcTL/fdAT in pure Tok over the PNG
decoder (every colour type/depth/interlace per frame,
palette/tRNS included). The frame covering `--time`
composites onto a transparent canvas: SOURCE/OVER
blend, dispose leave/clear-rect/restore-previous,
fcTL-before-IDAT means IDAT is frame 0, otherwise the
default image is a poster and not part of the
animation. Delay is num/den seconds (den 0 = 100,
0 clamps to 100ms); num_plays 0 loops forever, n
plays then holds the last frame, reported through
`tu_image_frames/duration/loop` in GIF loop terms.
Draw-list JSON images now carry frames/duration/loop.
Example `examples/round25.tui` (`round25.png`, art by
`make_round25_image.py`: 4 frames x 250ms).

Round 26 (0.30.0): colour-management seam — the image
pool is sRGB and painters never see another space.
PNG `sRGB` chunk is identity (intent reported),
`gAMA`/`cHRM` convert at decode (integer fixed point:
decode LUT, primaries matrix, sRGB encode LUT;
Display P3 and linear-light PNGs land correct),
`iCCP` and JPEG APP2 ICC profiles are reported with
the gAMA/cHRM fallback conversion when present.
`tu_image_colour/gamma/intent` (Tok/C/Rust
`image_colour`) and draw-list JSON report the source.
Example `examples/round26.tui` (`round26.png`, art by
`make_round26_image.py`: one picture as sRGB, linear
and P3 panels that match after conversion).

Round 27 (0.31.0): ICC profile application — matrix
RGB profiles (PNG `iCCP` inflated in Tok, JPEG APP2
segments reassembled in sequence order) convert to
sRGB at decode: rXYZ/gXYZ/bXYZ columns through
Bradford D50→D65, rTRC/gTRC/bTRC `curv`
(identity/gamma/table) and `para` (types 0–4) tone
curves, integer fixed point, colour kind 4, header
rendering intent reported. LUT-only, CMYK, grey and
malformed profiles keep kind 3 with the Round 26
fallback — never an error. Example
`examples/round27.tui` (`round27.png`, art by
`make_round27_image.py`: sRGB vs P3-ICC vs
linear-ICC panels that match).

Round 28 (0.32.0): animation live advance — compile
once, then `tu_set_time(ms)` re-decodes retained
GIF/APNG source bytes (8 MiB pool) in place in the
image pool when the frame covering the clock
changes, forwards, backwards and across loop wraps;
finite loops hold the last frame. No recompile, no
file re-read, draw ops/layout/image indices never
move. `tu_image_frame(i)` (Tok/C/Rust `image_frame`)
reports the pooled frame. Example
`examples/round28.tui` (`round28.png` at `--time
500`: GIF + APNG frame 2 of 4, spinner same clock).

Round 29 (0.33.0): text shaping / bidi seam — UTF-8
cell measure (combining/ZWJ 0, wide/emoji 2, identity
dot 1), cluster-safe wrap/ellipsis, base direction
from `dir=ltr|rtl|auto` or first strong character,
RTL right-align + visual-order paint, scene/HTML/a11y
`dir`, `tu_text_cells/dir/visual` (Tok/C/Rust).
Example `examples/round29.tui` (`round29.png`).

Round 30 (0.34.0): drag-drop / a11y live events —
64-entry event queue (drag-start/over/drop/cancel/
reorder, focus, announce; monotonic seq) drained via
`tu_event_*` (Tok/C/Rust), `live=polite|assertive`
regions + `tu_announce`, `tu_focus_set`; HTML
dispatches `tokui-drag-*` and speaks drag state into
an aria-live region. Example `examples/round30.tui`
(`round30.png`, `round30-a11y.json`).

Round 31 (0.35.0): WebP lossless (VP8L) decode in
pure Tok — predictor / cross-colour / subtract-green
/ colour-indexing transforms, meta prefix codes,
LZ77 + colour cache, VP8X ICCP (matrix applied) and
EXIF orientation; draw JSON `format` +
`tu_image_format(_name)` (Tok/C/Rust). Lossy VP8
is a line-numbered error, never a placeholder
(animated lossless landed Round 34). Example `examples/round31.tui`
(`round31.png`, art by the pure-stdlib literal
encoder `make_round31_image.py`).

Round 32 (0.36.0): OS accessibility bridge seam —
`tu_a11y_bridge_json("atspi"|"uia"|"ax"|"generic")`
(tree with stable ids, platform role names, states,
values, supported actions + queued live events
translated to platform event names; CLI
`--a11y-bridge OUT [--a11y-platform NAME]`) and
actions back in: `tu_a11y_action` (press / toggle /
select / expand / collapse / increment / decrement /
focus) + `tu_a11y_set_value` (textbox / slider /
select), queueing activate/state events. The host
owns the actual AT-SPI/UIA/AX calls. Example
`examples/round32.tui` (`round32.png`,
`round32-bridge.json`).

Round 33 (0.37.0): non-ASCII glyphs + shaping seam —
Tok Mono paints Latin-1 + Latin Extended-A (base +
diacritic composed at atlas time), combining marks
composed onto their cluster (e + U+0301 = e-acute),
and common symbols/arrows natively, both scales.
`tu_glyph_supported` / `tu_text_missing` /
`tu_text_shape` (cluster JSON: cells/dir/glyph/
Arabic joining form/ligature flag) Tok/C/Rust tell
a host exactly what still needs its font. Example
`examples/round33.tui` (`round33.png`).

Round 34 (0.38.0): animated WebP with lossless
frames — VP8X canvas + ANIM (background, loop) +
ANMF frame rects, alpha-blend/overwrite, dispose-
to-background, durations on the host clock
(`--time` / `tu_set_time` live advance, retained
source); format 7 `webp-anim`. Lossy VP8 frames
are the honest error. Example
`examples/round34.tui` (`round34.png`, art by
`make_round34_image.py`, 4x250ms).

Round 35 (0.39.0): Greek + Cyrillic glyphs — Tok
Mono paints Greek (capitals/lowercase/final sigma,
tonos + diaeresis) and Cyrillic (А-я, Ё, Ukrainian
ЄІЇҐ) natively: true Latin lookalikes reuse the
ASCII bitmap, the rest procedural strokes, Cyrillic
lowercase small-cap form; combining marks compose
onto Greek/Cyrillic bases too. Example
`examples/round35.tui` (`round35.png`).

Round 36 (0.40.0): OpenType seam —
`tu_ot_features` / `tu_ot_feature_supported` /
`tu_text_kern` / `tu_text_ot(s, features)` (Tok/C/
Rust) return a JSON shaping plan (liga/dlig/kern/
frac/smcp/case/tnum/onum/zero; liga+kern default,
`-tag` disables) with substitute codepoints,
advance and `kern_after` per cluster for a host
shaper; ligature glyphs U+FB00..FB04 paint
natively. Example `examples/round36.tui`
(`round36.png`).

## Honest limits

- The compiler alone has no reactivity; the runtime (below)
  binds ids/events/state through tok-js.
- Images are PNG/APNG/JPEG (baseline + progressive)/GIF/PPM/PAM/
  WebP lossless + animated-lossless (no arithmetic/
  lossless JPEG, no lossy WebP; WebP meta prefix
  groups cap
  128, side cap 1024; ICC
  matrix profiles applied, LUT/CMYK/grey profiles
  reported kind 3 with fallback, cHRM path has no
  chromatic adaptation; GIF/APNG live-advance needs
  the source retained in the 8 MiB pool and pool
  headroom for one scratch frame, else the compiled
  frame holds; image file cap 8 MiB);
  EXIF/eXIf orientation is IFD0-only.
  Caps 64 images / 524,288 pixels
  total. Bare `image` with no source is still a
  placeholder box.
- Text: Latin-1/Ext-A + symbols (Round 33), Greek
  + Cyrillic (Round 35) and ligatures (Round 36)
  paint natively; no OpenType GSUB/GPOS table
  parsing (Round 36 is the plan seam: kern is
  plan-only, native paint stays monospace, dlig/
  case/onum substitutes are host-supplied) and no
  CJK/Arabic/Hebrew/Armenian/Georgian or Greek
  polytonic glyphs yet (placeholder natively,
  `tu_text_missing` counts them, HTML/host shapes
  for real); caret indices are byte indices. Live
  events queue for the host to drain into the
  Round 32 bridge seam; no AT-SPI/UIA/AX calls
  in-tree (host owns them; the OS host integration
  and lossy VP8 WebP are scoped in SPEC's next
  queue, not built).
- HTML line breaks match native at the compiled viewport
  (pre-broken lines); other sizes reflow best-effort.
- Native scene is resolved for one viewport; `hide-under=`/
  `hide-over=` are the breakpoint mechanism (compile-width
  native, media-query HTML), not full reflow breakpoints.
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

Stage 3 / runtime + shell v1: `runtime/` hosts components
(.tui + tok-js logic) against the rust-services hardware
layer -- one component, or the shell: taskbar (clock, app
indicators, system summary), launcher (search/filter, image
thumb), terminal (scrollback, history, streamed
process.run output), files panel, sysinfo. Each component
has its own state; the host owns open/focus/z-order
(taskbar pinned top), compiles each visible component to a
draw list and composites them (offset + per-region clip)
into one frame, in-process through the tokui library
(`tokui_lib.tok --lib` object, own arena beside tok-js;
`--shellout` / `TOKUI_SHELLOUT=1` keeps the subprocess
path as fallback). services.call Promises
with capability denial as a visible rejection, timers
(setTimeout/setInterval, host-ticked), scripted
click/type/key/advance event injection, token via
env/fd/argv host-side only. Window
management is host-owned: pointer seam
(`--event pointer:down|move|up|dblclick:X,Y`) drives title
drag (capture/clamp, pure move recompiles nothing), edge
resize, right-side minimize/maximize/close controls,
taskbar toggle, edge snap with ghost preview; chrome
(shadow, RustyIDE-purple focus ring, dim title) is
composite rect/ring items around each component layer.
Demo:
`python3 runtime/shell/run_demo.py` -> runtime/shell-demo.png.
Terminal is a real PTY shell; live mode
(`--live-socket`) speaks the rust-shell-host protocol
(framed RGBA frames out, seat dispatch + ticks in,
inspect/state introspection) and is proven against the
real host's mock scanout in the sandbox. Agent door
(AGENTIC A1, `--agent-socket`): an agent principal
verified against rust-services drives the same desktop
through the same dispatch door — structured state
snapshot/diffs (`shell:read`), scoped attributed acts
(`shell:act:<comp>`), badge/cursor/STOP overlay, human
preemption, hash-chained audit with visible denials.
A2 approvals: `request_scope` → host-drawn card
(Once/15m/1h/Session, Deny/Never/Approve, sharp-grant
warnings) → time-boxed grant, badge/expiry live, expiry
re-request; Settings → Agents lists principals/grants/
audit with human revoke. Demo:
`runtime/agent/agent_demo.py --request-terminal`.
Until A3 manifests,
`shell:act:terminal` ≈ `process:run`; the UI says so. Honest seams:
evdev seat translation + DRM scanout are rustos-side and
not proven on hardware; no alternate-screen TUI. Build/run
in runtime/README.md (`bash build.sh` if the exec bit is
missing). Still ahead: on-box proof, component
imports/reuse. (wgpu painter subset landed Round 6;
host integration + on-box proof owed.)

Library API for hosts: `tokui.h` is the C ABI contract;
SPEC.md "Library" section has the model, buffer ownership,
caps and error model. Tok hosts `use "tokui.tok"` and call
the public `tu_*` API; Rust hosts use `crates/tokui`
(safe wrapper, `Tokui::compile/paint/composite`).
Interaction: `tu_hit_test(x, y)` / `tokui_hit_test` /
`Tokui::hit_test` reports the topmost `id=` node under a
point (kind, box, depth, window title controls included)
on the last compiled component, and `tu_focus_count` /
`tu_focus_id(i)` gives the focus order — hosts no longer
scan scene JSON themselves to dispatch clicks.

Erinsahootie/tok-ui. MIT, like the rest of the Tok family.

## Platform hosts

Native windows for the same .tui app: Linux/Wayland, Windows
(Win32), macOS (Cocoa), Android (NDK NativeActivity) and
iPhone/iPadOS (UIKit) hosts behind one small contract
(`hosts/tokui_host.h`), with a shared demo
(`hosts/host_demo.c`). Android proof so far is a fake-NDK
sandbox harness and iOS proof a stub-header syntax check —
neither is a device yet, see
[hosts/README.md](hosts/README.md).
