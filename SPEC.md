# ● tok-ui — SPEC (Stages 1–4 + library, v0.3.0)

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

### Flags

`primary` `ghost` `danger` (button variants), `sel` (selected
item/tab), `on` (toggle), `dim` (muted text), `bold`, `wrap` /
`nowrap` (text wrapping override, see Layout).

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
- `window`/`dialog` get a 40px title bar (title text left,
  controls right in Windows order: green horizontal line =
  minimize, yellow square outline = maximize/unmaximize,
  red circle with X = close; centres x+w-60/-40/-20, y+20)
  and padded content. `dock` is a 56px centred bar.
  `menu`/`list` are tight columns of `item`s. `scroll` is a
  column that clips (native) / scrolls (web).
- `button` is 36px tall; default is the hover-grey surface,
  `primary` is accent blue, `ghost` is transparent until hover
  (web) / flat (native), `danger` is red.
- `spacer` grows by default — `button … spacer label` pins the
  label to the far end with no other props.
- `image "photo.ppm"` (or `image "alt" src="photo.ppm"
  fit=cover`) loads a real image at compile time (below).
  Bare `image` with no source is a placeholder box.
- Icons are a fixed set, unknown name is a compile error:
  `folder file term clock wifi gear search home star plus x
  check trash music image user bell power arrow`.

## Design tokens

House palette (Pluto + RustyIDE purple; base/hover/
divider/white/accent/secondary/purple are the exact house
hexes, surface/border derived neutral shades, no Ubuntu
colours), one source of truth, emitted as CSS custom
properties on the web side and as the same hex values in the
native scene:

| Token | Value | Use |
|---|---|---|
| `--bg` | `#2E2E2E` | app background |
| `--surface` | `#383838` | panel/card/dock fill |
| `--hover` | `#434343` | hover / default button |
| `--border` | `#4A4A4A` | hairlines |
| `--divider` | `#C0C0C0` | dividers, on-colour |
| `--text` | `#FFFFFF` | primary text (white) |
| `--dim` | `#C0C0C0` | muted text (on-colour) |
| `--accent` | `#3E88FF` | Pluto blue: primary actions, selection |
| `--secondary` | `#A1C0EB` | secondary accents |
| `--purple` | `#CF7DFF` | RustyIDE purple: focus ring, avatar, highlights |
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
attributes are emitted for later tok-js binding.

### Native scene (JSON display list)

```json
{"viewport":[960,640],"ops":[
  {"op":"rect","x":0,"y":0,"w":960,"h":640,"fill":"#2E2E2E","r":0},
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
sizes are 10×14 (scale 2) and 15×21 (scale 3) from the 5×7
bitmap font; the packing mechanism is size-general.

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
- Accessibility is partial: semantic tags on the web side, no
  ARIA roles beyond what the tags imply, nothing native-side.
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
`__rtDispatch`. Shell v1 (`--shell DIR`, 960×640): taskbar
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

Version: `tu_version()` / `tokui_version()` report 0.3.0
(packed 300 = major*10000+minor*100+patch); `VERSION` is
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
