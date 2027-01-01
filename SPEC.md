# tok-ui Specification (Stages 1–4 and Library, v0.99.99)

A small UI framework written in Tok for web and rustos targets. It
provides grid and flex layout in a compact, token-efficient
implementation. It is not a Tailwind implementation; it is a compact set
of primitives with configurable defaults, intended to keep screen
definitions concise for human and automated authors.

## Architecture: single source, multiple outputs, build-time compilation

Tok currently has no browser/WASM target, so tok-ui is a **compiler
written in Tok** that runs at build time. One token-efficient source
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
  consume the same operations.

All outputs use the same source, layout rules, and tokens. The
built-in rasterizer paints the draw list to a PPM image so the
native path is visible and pixel-testable without hardware.

The compiler covers structure, style, layout, and painting.
Reactivity is implemented in the runtime (below), not in .tui source.
HTML output carries `id` (from the `id=` prop) and `data-kind`
attributes; the native scene carries the same ids in its ops.

The project name is `tok-ui`.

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

### Properties (all optional; defaults may be overridden)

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
| `state` | `normal off error warning active muted disabled charging online away offline unread` | icon state (icon node or node with `icon=`; aliases `on`=active, `disconnected`=off, `greyed`/`grayed`=disabled) |
| `level` | 0–100 | icon level for wifi/volume/battery/signal (icon node or node with `icon=`) |
| `id` | ident/string | carried to HTML `id` / scene op `id` |
| `shrink` | 0–16 | flex-shrink weight (default 1; 0 = rigid) |
| `src` | string | image file (PNG/JPEG/GIF/PPM/PAM), relative to the .tui file |
| `alt` | string | image alt text (or positional string with `src=`) |
| `fit` | `contain cover fill` | image fit in its box (default contain) |
| `scale` | `bilinear nearest` | image scale filter (default bilinear; image only) |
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
input placeholder="Name" value="Sample User" name=user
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

Default behaviours (all overridable):

- Containers lay out as a column unless named otherwise
  (`row`, `dock`, `tabs` are rows; `grid` is a grid; `stack`
  overlaps children full-box, paint order = source order).
- `window`/`dialog` get a 40px title bar (title text left,
  controls on the right in Windows order: horizontal solid blue rocket #3366FF =
  minimize, Violet square = maximize, double-ring
  (blue front/Violet back) = restore when maximized,
  red pixel-delete B (sparse/almost-gone, 7 pixels) =
  close; centres x+w-60/-40/-20, y+20. Native + HTML
  paint the resting glyph; rustos animates launch /
  orbit / pixel-dissolve from wm-model
  controlAnimation() frames)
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
- `image "photo.png"` (or `image "alt" src="photo.png"
  fit=cover scale=nearest`) loads an image file at compile
  time (below). Bare `image` with no source is a
  placeholder box.
- Icons are a fixed set of 162 named icons, drawn by tok-ui
  itself (native draw operations and HTML inline SVG; no
  external assets, no host icon theme). An unknown name is
  a compile error: `folder file term clock wifi gear search
  home star plus x check trash music image user bell power
  arrow documents downloads internet login logout bluetooth
  refresh back forward up down unknown tok stop pdf epub
  markdown play pause prev next rewind fastforward volume
  mute fullscreen repeat shuffle record exe bin deb rpm
  appimage flatpak snap msi dmg pkg apk jar iso archive
  disk torrent audio video image-file text word
  spreadsheet presentation csv json xml code script html
  css database font key certificate app library config
  log mic camera lock unlock eye battery signal sync upload warning headphones minimize maximize restore close launcher task-view widgets split-left split-right snap-layout pin ethernet airplane vpn saver sleep restart shutdown brightness moon quick-settings desktop pictures videos trash-full drive ssd usb optical network cloud new-folder cut copy paste rename share properties chevron remove edit save undo redo filter sort radio kebab meatball hamburger expand collapse shield info error success help loading monitor editor calculator calendar alarm screenshot browser`. `documents` is a
  stacked-pages glyph, `downloads` an arrow into a tray,
  `internet` a globe, `login`/`logout` an arrow entering or
  leaving a doorway bracket, `refresh` a circular arrow
  (restart/refresh), `back`/`forward`/`up`/`down` directional
  arrows (`arrow` remains the rightward alias), and
  `unknown` a file outline with a question mark for
  unrecognised file types, `tok` a page with a diamond
  token for `.tok` files, `stop` an octagon with an inner
  square, `pdf` a page marked PDF, `epub` a book marked
  with an E and bookmark, and `markdown` a page marked
  with an M and a downward arrow. Media controls:
  `play` and `pause`, `prev`/`next` track, `rewind` and
  `fastforward`, `volume` and `mute`, `fullscreen`,
  `repeat`, `shuffle`, and `record` (ring with filled
  centre; `stop` above completes the transport set).
  File-type icons: package and executable formats `exe`
  (window with play mark), `bin` (chip), `deb` (package
  with swirl), `rpm` (disc), `appimage` (page with
  landscape), `flatpak` (open box), `snap` (lightning
  bolt), `msi` (installer page), `dmg` (disc with
  download arrow), `pkg` (taped parcel), `apk` (robot
  head) and `jar` (jar with bean); `iso` (disc), `archive`
  (zippered case), `disk` (floppy/disk image) and
  `torrent` (magnet); `audio` (waveform page), `video`
  (play frame) and `image-file` (picture page, distinct
  from the `image` picture glyph); documents `text`,
  `word` (W page), `spreadsheet` (grid), `presentation`
  (chart board) and `csv` (dotted grid); data and code
  `json` (braces), `xml` (angle brackets with slash),
  `code` (bracket window), `script` (prompt page),
  `html` (bracket page) and `css` (hash page); and
  `database` (cylinder), `font` (letter A), `key`,
  `certificate` (sealed page), `app` (four tiles),
  `library` (book spines), `config` (sliders) and `log`
  (dotted list). The file-manager model maps file
  extensions to these names (`iconForName`, with the
  `EXT_ICONS` table; compound archive suffixes such as
  `.tar.gz` resolve as `archive`, directories as
  `folder`, and unrecognised names as `unknown`). Icons use a consistent 24-unit
  grid and 2-unit stroke, take the current text/theme-token
  colour, remain legible at 16px, 24px and 32px, and paint
  in the dim token colour when `disabled`.
  Icon states are written with `state=` on an `icon` node or
  any node carrying `icon=`, for example `icon wifi state=off`,
  `icon wifi state=error`, `icon wifi disabled` (greyed, the
  `disabled` flag) and `button "Wi-Fi" icon=wifi state=error`.
  `off`/`muted` paint the glyph dim with a diagonal slash
  (wifi/bluetooth/internet disconnected, mic/camera/eye/bell
  off or muted); `error` adds a danger-token badge with a
  white cross; `warning` adds a warn-token triangle badge;
  `active` (alias `on`) paints the accent token (bluetooth
  connected, mic live, download/upload/sync running, power
  on); `disabled`/`greyed` paint the dim token; `charging`
  adds a warn bolt (battery); `online`/`away`/`offline` add a
  presence dot (user); `unread` adds an accent dot (bell).
  `level=0..100` drives meter glyphs: `icon wifi level=20`
  (weak arcs; 0 = dot only), `icon volume level=40`,
  `icon battery level=15` (fill bar, danger at or below 20,
  warn at or below 40; combine with `state=charging`), and
  `icon signal level=75` (filled bars). Lock/unlock and
  play/pause are separate glyphs (`icon lock`, `icon unlock`,
  `icon play`, `icon pause`), as are `mute`, `moon`
  (do-not-disturb/focus), `sleep`, `restart` and `shutdown`.
  State and level are carried in the native scene
  (`"state"`/`"level"` on icon ops), painted into the draw
  list, and emitted in HTML as `state-*` classes with inline
  SVG overlays using the same theme tokens. An unknown state,
  a level outside 0..100, or `state=`/`level=` on a node
  without an icon is a compile error.
  Every icon also has a `domain.name_state` alias; short
  names keep working and aliases canonicalise to the short
  name in scene/HTML output. Domains: `win.*` (window/shell),
  `shell.*`, `net.*`, `pwr.*`, `snd.*`, `nav.*`, `act.*`,
  `ui.*`, `file.*`, `dev.*`, `app.*` — for example
  `icon net.wifi`, `icon win.minimize`, `icon app.files`,
  `button "Settings" icon=app.settings`. A state suffix
  presets `state=`: `icon net.wifi_off`, `icon net.wifi_error`,
  `icon shell.notifications_unread`, `icon snd.mic_muted`.
  A level suffix presets `level=`: `net.wifi_0`..`net.wifi_4`,
  `pwr.battery_0`..`pwr.battery_4`, `net.signal_0`..`net.signal_4`
  (steps of 25) and `snd.volume_0`..`snd.volume_3`.
  Icons carry stable numeric ids in scene output
  (`"icon_id"`): canonical icons 0..161 in the order listed
  above, then contiguous level blocks wifi 162..166,
  battery 167..171, volume 172..175, signal 176..180, so a
  level id is the block base plus the level step.
  `tools/icon_atlas.py` exports a compact glyph atlas
  (16 columns, padded cells, `--size 20|24`) as an alpha PNG
  plus a JSON manifest with pixel rects and UVs for runtime
  tinting; vector draw operations remain the source of
  truth and the atlas is a derived cache. Cell size is
  `size + 2*pad` (pad 4 by default); glyph `i` sits at
  column `i % 16`, row `i // 16`, pixel rect
  `(col*cell + pad, row*cell + pad, size, size)`, UV rect
  that divided by the atlas dimensions.

## Design tokens

Configurable defaults: the default theme is neutral (accent `#2563EB`,
hover `#3B82F6`, depth `#1F2937`, secondary `#0F766E`, highlight
`#38BDF8` over the grey ramp). An alternate theme is available by
explicit opt-in (`tu_theme(1)` / `tokui_theme(1)`), may be selected
explicitly by rustos/Pluto, and is not required to use tok-ui. Any token
may be overridden (`--token name=#RRGGBB` / `tu_token(name, rgb)`);
unknown tokens and themes are rejected. Other defaults are likewise
configurable: native light mode (`tu_mode(1)`/`--mode light`; dark is
the default), metric tokens (`tu_metric`/`--metric`:
radius-small/control/panel/window/dock, titlebar-height, spacing density
unit), and window-control side/style (`tu_controls`/`--controls
left,plain`; right side and the default style are the defaults). The
palette values and state rules below describe the alternate theme. Three
layers: primitives -> semantics ->
components. Values are consistent between native output and CSS
variables. The shell uses dark mode by default; light mode is defined
for HTML (`prefers-color-scheme`).

Primitives: Violet `color/violet/500 #8F00FF`, Indigo
`color/indigo/700 #4B0082`, Turquoise `color/turquoise/400
#40E0D0`, Vibrant Blue `color/blue/600 #0339F8`, Vibrant
Indigo `color/indigo/500 #3C40C6`; derived turquoise tints:
muted `#2EB8A8`, deep
`#0E7C72`. Grey ramp: 950 `#101014`, 900 `#1A1A21`,
850 `#23232C`, 800 `#2E2E38`, 700 `#3D3D4A`, 600 `#555562`,
500 `#737382`, 400 `#9A9AA8`, 300 `#BEBEC9`, 200 `#D6D6DE`,
100 `#E8E8EE`, 50 `#F4F4F8`, 0 `#FFFFFF`.

State rule: non-active = greyed outline `#737382`,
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
is the depth/titlebar fill with white text (12.95) and remains a dark
surface in light mode.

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

Legacy Pluto palette (documented for reference):
bg `#2E2E2E`, surface `#383838`, hover `#434343`, border
`#4A4A4A`, divider `#C0C0C0`, accent `#3E88FF`, secondary
`#A1C0EB`, purple `#CF7DFF`. A possible Pluto application of the
alternate palette is documented in PLUTO-PALETTE.md. Pluto integration
is not part of the current implementation.

- Spacing: 4px scale — `gap=3` is 12px, `pad=4` is 16px.
- Radius: slightly rounded by default —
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
  overpaints the curve.
- Type: **Tok Mono**, the default bundled font, designed in RustyIDE
(`docs/TOK-FONT.md`, revision c2360ec): stroke polylines on a 10×20
cell, every
  confusable pair intentionally distinct (dotted `0`, flag+base
  `1`, hooked `l`, barred `I`, broken `|`, open `r`). Native
  rasterizer paints its bitmaps (`font.tok`, generated by
  `gen_font.py` from the ported stroke source). Second bundled font:
  **Sightline** (designed for AI and human screenshot readability;
  `fonts/Sightline.ttf` v1.1 +
  `fonts/SIGHTLINE-NOTES.md`), rasterized by
  `gen_sightline.py` into `sightline.tok` at the same cells/
  advance, so layout never moves. Select with
  `tu_set_font(0|1)` / `font_select(id)` / CLI
  `--font tok-mono|sightline` (Tok Mono default); both are in
  the shell font-picker defaults. HTML/CSS names
  `"Tok Mono"` first in the stack (`"Tok Mono", "Sightline",
  ui-monospace,
  SFMono-Regular, Menlo, Consolas, monospace`) at 14px base,
  18px heading, 12px small — no webfont is embedded, because
  Tok Mono is not currently provided as TTF/OTF (stroke data and a tested
  bitmap rasterizer are provided; outline/TTF generation is handled on
  the RustyIDE side), so
  browsers without it installed fall back to system mono.
  Monospaced type is a design requirement: it provides consistent text
  measurement in the browser and on hardware.

### Text measurement (approximation)

Layout measures text as monospace: 12px advance per character at
base size (Tok Mono bitmap 10×20px in a 12px advance), 18px
advance for `heading` (bitmap 15×30px). Advance and line steps
(18px label / 26px heading) are unchanged from the previous 5×7 font,
so layout, wrap and ellipsis measure exactly as before; only
the glyphs and their centred vertical offset changed. Coverage
is printable ASCII; any other byte paints a visible placeholder
(hollow box + diagonal), except U+25CF `●`, the identity dot,
which paints as a filled circle (measure stays byte-based, so
it still advances three cells). The
browser side uses an installed monospace font at 14px, whose advance is
close to but not exactly 12px, so a text-heavy row may differ by
a few pixels between outputs. Boxes, gaps, and alignment match;
glyph shapes may differ.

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
  row; `grow`/stretch expands past the limit. HTML emits the
  same pre-broken lines (one block span per line), so line
  breaks match the native scene exactly at the compiled
  viewport; at other viewport sizes CSS reflows on a best-effort basis.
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
are semantic form elements: checkbox/radio/toggle are a `<label>`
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
image), `image` (`fit`, `scale`, `src`, natural `iw`/`ih`).
Paint order
is op order. Ops that paint outside their clip carry a `clip`
box. Ops from a node with `id=` carry that `id`. The scene is
the layout-level view; hosts paint the draw list below, not
the scene.

### Images

Decoded in Tok at compile time, no external dependencies:
PNG, JPEG baseline + progressive, GIF87a/89a (Round 23:
pure-Tok LZW, global/local palettes, interlace,
transparency, disposal 0-3, NETSCAPE2.0 loop; the frame
covering the host clock at compile time composites onto
the logical-screen canvas — see Round 23 additions),
PPM `P6`/`P3` (opaque) and PAM `P7`
with `DEPTH 3`/`4`
(alpha kept), `MAXVAL` 1–255 (samples scaled to 255), `#`
comments in PPM headers. PNG support is a pure-Tok decoder:
chunk walk with CRC-32 verification, zlib/DEFLATE inflate
(stored, fixed- and dynamic-Huffman blocks, Adler-32
verified), all five scanline filters and Adam7 interlace.
Colour types 0 grey / 2 RGB / 3 palette / 4 grey+alpha /
6 RGBA at every bit depth PNG allows for the type
(1/2/4/8/16); 16-bit samples keep the high byte, sub-byte
grey scales to 0–255, `tRNS` is honoured for types 0/2/3,
`PLTE` for type 3 (a suggested palette on 2/6 is ignored).
Colour chunks are honoured at decode (Round 26 seam:
`sRGB` identity, `gAMA`/`cHRM` converted to sRGB,
`iCCP` reported with fallback conversion); other
ancillary chunks are ignored. `eXIf` orientation is
honoured (Round 21); APNG animation decodes on the
clock seam (Round 25).
Unknown critical chunks, a preset zlib dictionary,
interlace methods other than 0/1 and PNG files over 8 MiB
are compile errors. Source paths resolve relative to the
.tui file, then the cwd. Missing or corrupt files are
line-numbered compile errors, never a silent placeholder.
Intrinsic size is the natural size (capped at 480px wide);
`w=` alone or `h=` alone keeps aspect, stretch/grow width
re-derives height from aspect. `fit=contain` letterboxes
over the surface colour, `fit=cover` centre-crops,
`fit=fill` stretches (`stretch` is an accepted alias).
`scale=bilinear` (the default) blends the 2×2 source
neighbourhood premultiplied by alpha on upscale/1:1 and
area-averages the exact footprint on downscale
(Round 22); `scale=nearest` is the pixel-art opt-in. Corners are rounded (r=8) with a
border ring over the image. Web output embeds the decoded
pixels as a 32-bit BMP data URI with `object-fit` matching
`fit` and `image-rendering:auto`/`pixelated` matching
`scale`, so the page stays self-contained. Limits: 64
images, 1024px per side, 524,288 pixels total across all
images (the compiler output-buffer bound). JPEG is baseline (Round 11) + progressive (Round 16);
arithmetic/12-bit files are compile errors.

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
| `line` | `x1 y1 x2 y2 width color` | capsule line, round limits |
| `fill_circle` | `cx cy r color` | filled circle |
| `ring` | `cx cy r width partial color` | ring stroke; `partial=1` omits the bottom-left quadrant (spinner/wifi) |
| `image_blit` | `img x y w h r sx sy sw sh scale` | RGBA image `img` src rect scaled into dst rect, rounded corners `r`, `scale` = `bilinear`/`nearest` |

Fit is resolved at lowering time: `image_blit` already
carries the letterboxed/cropped dst+src rects, so hosts only
blit. JSON encoding: `{"format":"tok-ui-draw","version":2,
"viewport":[w,h],"atlas":{...},"images":[{"w":..,"h":..,"frames":..,"duration":..,
"loop":..,"colour":..,"gamma":..,"intent":..,
"rgba_b64":"..."}] (animation + colour totals, Rounds 25/26;
additive, .tdl unchanged),"ops":[...]}` — portable and debuggable;
the demo page `demo-canvas.html` embeds it and replays the
same ops on a browser `<canvas>` (image smoothing on for
`scale:"bilinear"`, off for `"nearest"`, matching the
reference rasterizer's filter choice; the browser's exact
bilinear weights are its own).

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
25 sw u16    27 sh u16     29 filter u8   30..31 zero
```

Kind ids in table order (`clip_push`=0 … `image_blit`=8).
Field meanings match the JSON names (`line`: w/h are x2/y2;
`fill_circle`/`ring`: x/y are cx/cy; `border_rect`: col/alpha
are the fill, auxcol/auxalpha the border, aux the width;
`ring`: ax is `partial`; `image_blit`: aux is the image
index, ax/ay are sx/sy, sw/sh at bytes 25/27, byte 29 is
the scale filter: 0 = nearest, 1 = bilinear, anything
else is rejected; 0 is the legacy reserved value, so
pre-Round-5 files paint nearest exactly as before).
Version 1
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
  divides each lane by the variable `denom`. Requires a bitwise-capable
  Tok implementation (`& | ^ ~ << >>`). RISC-V assembly compiles; RISC-V
  execution validation of the bitwise operations remains pending, and
  compilation alone does not constitute execution validation.
- **Image blits** sample at pixel centres. Nearest:
  `src = s + (2*dst+1)*s_size/(2*dst_size)`. Bilinear
  (default): the dst centre maps into src space in
  1/256px, clamped to the src rect (edge replication, so
  a cover crop never samples outside its crop), and the
  2×2 neighbourhood blends premultiplied by alpha (a
  transparent pixel's RGB cannot bleed); at 1:1 the
  position is exact, so unscaled images are
  pixel-identical under either filter. Downscale
  (Round 22): a down axis area-averages the dst pixel's
  exact src footprint with fractional edge weights
  (separable with the up axis's bilinear taps),
  premultiplied and crop-clamped; the wgpu painter's
  mip chain is the GPU approximation.
  Alpha from the sampled pixel × op alpha, rounded-corner
  coverage from the same SDF in the corner bands, clip
  honoured like every op. Compositing preserves the
  filter byte.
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
max, height = sum, limit 512×512; glyph `ay` shifted), images
concatenate (image index shifted). Limits are cumulative and
clean errors naming the layer: 131,072 ops incl. clip ops,
64 images, 524,288 image pixels. Every layer is validated
like `--paint`; merged bytes are built and re-parsed in
memory before writing, so errors never leave partial output.
Compile-mode viewport minimum is 16×16 so small component
regions (a 960×56 taskbar) compile. Synthetic chrome items
interleave with layers in argument (paint) order:
`--rect X,Y,W,H,RRGGBB,ALPHA,RADIUS` emits one fill_rect,
`--ring X,Y,W,H,RRGGBB,ALPHA,RADIUS,WIDTH` one border_rect
with transparent fill (limits: 64 items, 48 rects, 16 layers).
The shell host uses them for desktop background, window
shadow strips, focus ring, unfocused title dim and the
snap ghost, so chrome needs no extra component compiles.

## Exclusions and known limitations

- The compiler outputs alone have no reactivity; reactivity
  lives in the runtime (below), not in .tui source.
- No animation except the CSS spinner; native spinner is a
  static ring segment.
- Images are PNG/APNG/JPEG (baseline + progressive)/GIF/PPM/PAM/
  WebP lossless (no arithmetic JPEG, no lossy/
  animated WebP; ICC matrix
  profiles applied Round 27, LUT/CMYK/grey reported
  kind 3, cHRM path no chromatic adaptation;
  GIF/APNG live advance Round 28 within the retained
  pool; EXIF/eXIf orientation IFD0-only),
  and HTML
  embeds BMP data URIs (uncompressed — a large image
  makes a large page).
- Theming uses configurable tokens: neutral default theme, alternate
theme by explicit opt-in, and per-token overrides
  (above); per-node `fg=`/`bg=` colour props also exist.
- No responsive breakpoints: the native scene is resolved for
  one viewport; the web page uses the same flex/grid rules and
  reflows, but there is no breakpoint syntax.
- Accessibility support is incomplete: semantic tags + form/ARIA
  attributes on the web side (above), and since Round 24
  a native accessibility tree export (`tu_a11y_json`,
  below) for hosts to bridge to a screen reader; the
  scene/draw list itself stays paint, and live-region /
  focus-event handling remains the host responsibility. No
  caret/text-editing, select popup, or form submission in the
  compiler — reactivity and input live in the runtime/host.
- The CPU rasterizer is the reference painter; a wgpu GPU
  painter subset lives in `crates/tokui-wgpu` (Round 6,
  docs/wgpu-painter.md; target-device rendering validation remains pending). No
  sub-pixel positioning: ops are integer pixels, coverage
  is the only anti-aliasing.
- Limits: 131,072 draw ops, 512 atlas glyphs, atlas 256×512 max,
  64 images / 524,288 image pixels total, 1,024 wrapped lines
  per text node.

## Stage 3/4 / runtime + shell v1 (implemented)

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
injection is the input seam; physical seat input feeds the same
`__rtDispatch`. Component imports: `ui.embed("counter.tui",
{key, ...props})` (or a declarative `embed "counter.tui"
key=a label="Apples"` node in template source) instantiates
another component file (.tui + optional sibling .js, fresh
logic scope and state per instance, props via `ui.props`,
`{{prop}}` substitution for logic-free .tui); instance ids
are namespaced (`main--a--inc`) and clicks route to the
owning instance; cycles/missing files render a visible
error panel. Round 10 adds embedded focus (input/key
routing + Tab), slots/children and unmount (see Round 10
additions). See runtime/README.md "Component imports". Shell v1 (`--shell DIR`, 960×640): taskbar
(clock, app indicators, system summary), launcher
(search/filter, icons, image thumb), terminal (PTY-backed /bin/sh: process.input keystrokes,
ANSI/CR rendering, process.resize on geometry change,
labelled command-at-a-time fallback only if PTY refused),
files panel, sysinfo. Demo:
`python3 runtime/shell/run_demo.py` → `runtime/shell-demo.png`.
See runtime/README.md for checks and measured repaint
medians (test-environment load varies).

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
cursor_x/cursor_y), not painted. Physical seat input feeds
the same `rt_pointer` calls.

Live mode (`--live-socket PATH`, runtime/README.md):
rust-shell-host protocol v1 — hello, framed RGBA8 frames
out (cursor name+x/y, focused, component summary), input/
tick/inspect/shutdown in. `inspect` replies `state` with
per-component geometry and dispatchable action ids.
Disconnect reconnects bounded, then exits 3 visibly.
Repeated `--root` = multi-root grants (`ui.roots()`).

Agent interface (AGENTIC A1, `--agent-socket PATH`, live only;
runtime/README.md has the protocol): one agent principal,
identity verified against rust-services hello (badge from
issued grants, token host-side only, revoke drops the
session). `shell:read` = seq-numbered state snapshot +
diff subscription (windows/actions — declared via
`ui.action`, derived scene ids marked — receipts with
bytes/approx-tokens, visible truncation);
`shell:act[:<comp>]` = attributed dispatch through the
same `__rtDispatch`/`rt_pointer` interface (agent cursor,
control flash, badge overlay, host-drawn STOP, human
preemption, rate/budget limits); `shell:window` = WM ops;
`audit:read[:all]` = local hash-chained shell audit
(denials first-class). Until A3 manifests,
`shell:act:terminal` ≈ `process:run` and the interface displays this equivalence.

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
`grant.list` agent-interface shape matches the server.
Settings → Agents component: principals/live
grants/pending/audit + human one-tap revoke, denials
visible; authority is the session principal until A3.

## Library: tokui in-process (for the rustos host)

Version: `tu_version()` / `tokui_version()` report 0.99.99
(packed 9999 = major*10000+minor*100+patch); `VERSION` is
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
  `tu_comp_error_label()` reports the reason and nothing was emitted;
  on true `tu_out()` is the merged `.tdl` and the merged
  list is current. Limits: 16 layers, 64 items, 48 rects,
  9,216,000 total staged layer bytes, cumulative op/image/
  atlas limits as CLI composite.
- Component store (hosts with no arena room): 8 slots in
  the library arena, scene limit 65,536 / draw list limit
  524,288 bytes. `tu_stage_scene_from_out(n)` +
  `tu_commit_staged(slot, scenelen, tdllen)` store both
  atomically (limit failure keeps the last good pair);
  `tu_stored_scene/tdl(slot)`, `tu_comp_layer_stored(slot,
  label)` composites a stored list.

Limits overall: 8,192 components, 32,768 scene ops, 131,072
draw ops, 64 images / 524,288 px; coordinates are i16 on
the wire, so source paint and `.tdl` paint agree exactly.
Draw ops are stored as 32-byte wire records and the
framebuffer packs 2 px/i64, keeping library globals
~35 MiB of its arena.

Not yet implemented: physical input devices and scanout (rustos host;
live mode validated against its simulated scanout), Pluto
host, component imports/reuse, cursor sprite (host
composites it), alternate-screen terminal. (wgpu painter
subset was introduced in Round 6; host integration remains pending.)

## Platform hosts (stage 1: Linux, Windows, macOS, Android, iOS)

`hosts/tokui_host.h` is the host contract: the host owns the
window and event loop, the app paints RGBA8 frames on demand
and receives platform-neutral events (resize+scale, pointer,
scroll, key, committed UTF-32 text, touch, focus, quit),
plus UTF-8 clipboard and named cursors. One host linked per
binary; single thread; errors are codes.

Hosts: Linux/Wayland (`hosts/linux_wayland.c`, wl_shm,
generalised from the previously validated gist-browser shim; clipboard/cursor/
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
addresses cross the ABI). Windows/macOS compilation validation is performed in CI
(`hosts/ci/hosts.yml.draft`, workflow files require a web-UI or
standard Git installation). Android validation currently uses a
simulated-NDK test harness (`hosts/tests/run_android_fake.sh`); it is
not compilation with the NDK or a device run. iOS validation currently
uses a test-double UIKit header syntax check
(`hosts/tests/run_ios_fake.sh`); it is not an Xcode compilation, signing
operation, or device run. Full detail: `hosts/README.md`.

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
  all, limit 8192 nodes), HTML uses spacer rows.
  tu_scroll_to re-runs layout+scene+draw without re-parse.
- CPU raster remains the reference painter (documented fallback); a GPU
host paints the same draw ops.

## Round 3 additions (0.6.0)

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
`examples/drag.tui`. Known limitations: single payload
type per node (no multi-format clipboard payloads), no
OS-level file drag-in (hosts map that to a session),
no auto-scroll while dragging, ghost is a labelled
panel not a live snapshot of the source subtree.

## Round 4 additions (0.8.0)

- **Table colspan**: `cell "Name" colspan=2` (1..12,
  cell-only, line-numbered errors otherwise). Logical
  columns = widest row by spans; a spanned cell takes
  that many equal shares (or its fixed `w=` across the
  span), short rows still reserve trailing shares so
  columns align, `tu_table_sort` column lookup is
  span-aware, HTML emits `colspan="N"` on th/td.
  Rowspan was not yet supported at that stage.
- **Momentum scroll**: `tu_scroll_fling(id, vel_px_s)`
  (clamped +-8000), host calls `tu_scroll_tick(id,
  dt_ms)` per frame until `tu_scroll_flinging` reads 0;
  `tu_scroll_velocity` / `tu_scroll_stop` read/cancel.
  Velocity decays ~325ms time constant, stops under
  12px/s, dies at bounds (no bounce/overscroll).
  Manual scroll calls cancel a fling. Tok/C/Rust.
- **Clipboard + edit**: core clipboard buffer
  (`tu_clipboard_set/get/clear`, survives recompile;
  host syncs the OS clipboard -- selection ownership
  stays host-side). `tu_edit_copy/cut/paste/insert/
  backspace(id)` act on input/textarea honouring
  caret/selection, repaint immediately, return bytes
  copied or the new caret; `tu_value(id)` reads the
  current value. Input strips newlines, tab becomes a
  space. Indices are bytes (multi-byte UTF-8 counts per
  byte-based indexing is a known limitation). Tok/C/Rust.
- **IME seam**: `tu_ime_begin/update/commit/cancel/
  active/text`. Composition preview paints at the caret
  in Turquoise with an underline over the committed
  value (the value does not shift until commit; known limitation);
  commit with empty text commits the preview. Host owns
  the IME/candidate window. HTML input/textarea
  fire bubbling `tokui-ime` / `tokui-clipboard`
  CustomEvents; native browser editing remains browser-managed.
Example: `examples/round4.tui` (+ html/png).

## Round 5 additions (0.9.0)

- **PNG decode**: pure Tok, no external deps (see Images
  above for the supported colour types/bit depths/
  interlace and the known limitations). Decoded pixels travel
  in the draw list exactly like PPM/PAM pixels, so every
  host paints PNGs with no decoder of its own.
  `tu_images()` / `tu_image_w/h/alpha(i)` (C
  `tokui_image_*`, Rust `images()` / `image_size(i)`)
  query the decoded table; -1/`None` out of range.
- **Bilinear scaling**: `scale=bilinear` is the default
  for `image`; `scale=nearest` opts back into pixel-art
  sampling. The filter rides the scene op (`"scale"`),
  the draw-list JSON (`"scale"`), `.tdl` byte 29
  (0 nearest = legacy, 1 bilinear), HTML
  `image-rendering`, and canvas smoothing. Example:
  `examples/round5.tui` (+ html/png; run
  `examples/make_round5_image.py` first for the art).

## Round 6 additions (0.10.0)

- **Table rowspan**: `cell "core" rowspan=2` (1..12,
  cell-only). Placement walks rows top-to-bottom skipping
  columns a rowspan still reserves (HTML rule: omit covered
  cells, following cells shift right; a colspan cell also
  shifts past a reserved column, so placed rectangles never
  overlap). The spanned cell's box is the sum of its rows
  (text centred, `sel` fill and dividers span, painted
  after row backgrounds so zebra cannot cover it); a
  rowspan `h=` taller than its rows distributes the deficit
  evenly across the span; `w=` fixes the reserved column.
  Empty continuation rows keep their height. Line-numbered
  errors: rowspan past the last row, rowspan crossing
  between head and body rows (browsers clip; tok-ui reports an error).
  `tu_table_sort` is span-aware both ways: the covering
  cell answers for a logical (row, col), and body rows
  joined by a rowspan sort as one group keyed by its first
  row. HTML emits `rowspan="N"` (+ vertical-align:middle).
  Example: `examples/round6.tui` (+ html/png). Known limitations: extra cells
  shift right instead of erroring (HTML behaviour), sort
  keys a group by its first row only. (`rowspan=0`
  span-to-end was introduced in Round 19.)
- **wgpu painter subset** (`crates/tokui-wgpu`, scope in
  `docs/wgpu-painter.md`): parses `.tdl` v1/v2 with the
  same limits/rejections, lowers every op to instanced quads
  (border = fill + ring), one pipeline whose fragment
  shader implements the CPU coverage formula
  `clamp(0.5 - d, 0, 1)` (rounded-rect/border-ring/capsule/
  circle/ring-wedge SDFs, glyph atlas, premultiplied image
  textures with src-rect-clamped UVs, clip = scissor
  batches, premultiplied source-over). Adapter is logged
  by name + backend; when no adapter is available, an explicit stderr
  message and typed error are produced so that the host falls back to
  the CPU painter, in accordance with the hardware-GPU requirement.
  Test-environment validation covers compilation, unit tests, WGSL
  validation, and the no-adapter fallback. Target-device rendering
  validation remains pending (HD 4600; likely GLES backend).
  Known limitations: target must equal viewport (no scale/offset or
  composite regions yet), textures re-upload per prepare,
  non-sRGB unorm target required to match CPU bytes.

## Round 7 additions (0.11.0)

- **wgpu scale/offset + composite regions**
  (`crates/tokui-wgpu`): `Transform { origin, scale }`
  (uniform only; scale finite 0.05..16, origin finite —
  bad values are a typed `BadTransform`, never silently
  approximated). `paint_at(prep, view, target, t, clear)`
  paints into any target size; `clear=false` composites
  over existing pixels (shell layers: page, then chrome).
  `render_rgba_at` / `render_layers` are the offscreen
  forms. Fragment SDFs still evaluate in logical space;
  coverage fringe scales to one target pixel
  (`clamp(0.5 - d*scale, 0, 1)`), glyphs stay
  nearest-texel, image UVs unchanged. Clip batches map
  through `transform_clip` (floor near / ceil far, clamp
  to target, off-target batches skip — no zero scissor).
  Instance buffer is uploaded once in `prepare` and
  reused (texture re-upload per prepare remains).
  Example `examples/round7.tui`; demo
  `paint_tdl IN OUT SCALE OX OY`. Known limitations: no rotation /
  non-uniform scale, no dirty-rect partial repaint,
  target-device validation on HD 4600 remains pending (the test
  environment has no adapter; tests assert the explicit fallback there).

## Round 8 additions (0.12.0)

- **Overscroll bounce**: dragging or flinging past a
  scroll bound rubber-bands instead of dying flat.
  Excess moves at 1/3 rate, capped at a third of the
  viewport (24..72px); the clamped offset
  (`tu_scroll_y`, thumb) never leaves [0, max] — content
  paints shifted by the overscroll, scrollbar included
  at the specified position. `tu_scroll_overscroll(id)`
  reads signed px past the bound (0 inside/unknown);
  `tu_scroll_release(id)` after a drag, then
  `tu_scroll_tick` springs back (~90ms time constant);
  `tu_scroll_flinging` reads 1 through the spring.
  Fling-into-bound overshoots then settles at the bound;
  manual to/by/wheel/page/thumb cancels overscroll;
  `tu_scroll_stop` snaps back at once. Works with no
  overflow (short content still pulls) and virtual
  lists. Tok/C/Rust (`scroll_overscroll`/`scroll_release`).
  Example `examples/round8.tui`. Known limitations: vertical
  only (scroll itself is vertical-only), HTML keeps
  native browser overscroll, no pull-to-refresh hook.

## Round 9 additions (0.13.0)

- **wgpu texture caching**: atlas/image textures are
  cached in `Gpu` by content key (dims + format tag +
  length + FNV-1a/SipHash of the uploaded, premultiplied
  bytes), LRU 64 entries / 32 MiB, oversize never cached.
  Re-`prepare` of an unchanged draw list uploads nothing;
  a changed image is a different key, never stale.
  `gpu.cache_stats()` / `gpu.clear_texture_cache()`;
  eviction cannot break a live `Prepared` (wgpu handles).
- **Dirty-rect repaint**: `paint_dirty(prep, view, target,
  Transform, &[DirtyRect])` repaints only dirty rects of
  a host-retained frame: each rect clears to transparent
  (replace-blend quad, scissored), intersecting batches
  repaint scissored to clip ∩ dirty, other batches draw
  nothing. `coalesce_dirty` merges exact-cover neighbours
  (never grows the area); overlapping/non-positive rects
  are typed errors, empty dirty is `Ok(0)`. The draw list
  must repaint the dirty region fully (background
  included). `plan_dirty` exposes the headless plan.
  Example `examples/round9.tui` (+ html/png). Tests:
  tokui-wgpu 8 -> 11 (coalesce/plan + cache LRU headless;
  dirty-region and cache rendering on a physical adapter, explicit
  no-adapter fallback asserted in the test environment). Known
  limitations: host owns
  frame retention + dirty tracking, no automatic diffing
  of draw lists; target-device validation on HD 4600 remains pending.

## Round 10 additions (0.14.0)

- **Embedded focus** (runtime prelude): clicking inside
  an embedded instance, `instance.focus()` or `ui.focus()`
  focuses it (one per root; root click blurs). Empty-id
  typed input/key dispatches route to the focused
  instance's `ui.onInput`/`ui.onKey`, else the root;
  `Tab`/`Shift+Tab` cycle focusable instances (mounted,
  listening for input/keys/focus, creation order) then
  the root. `ui.onFocus`/`ui.onBlur`, `ui.focused()`,
  `instance.focused()/blur()`.
- **Slots**: `ui.embed(path, {children: src, slots:
  {name: src}})`; child splices with `ui.slot()` /
  `ui.slot("name", fallback)` or `{{slot}}` /
  `{{slot:name}}` / `{{children}}` in a static `.tui`.
  Slot source expands/namespaces as the parent's, so
  slot ids route to the parent. `ui.hasSlot(name)`.
- **Unmount**: `instance.unmount()` / `ui.unmount(key)`
  (idempotent) runs `ui.onUnmount` hooks children-first,
  clears timers the instance created, drops it from
  parent/routing/broadcasts/focus; `render()` is empty,
  `setProps`/`update` no-op. Parent must also stop
  rendering it (a declarative embed left in the template
  re-creates it fresh); re-embedding the key is fresh
  state. `ui.instance(key)` reaches declarative embeds.
  Demo `runtime/demo/focus-demo.js` + `note.tui`;
  example `examples/round10.tui` (+ html/png). Tests:
  runtime imports 18 -> 26. Known limitations: declarative embed
  has no children-block syntax yet (Round 14),
  focus is instance-granular (no per-field focus ring
  state in the scene), timers created outside instance
  code (host callbacks) are not owned.

## Round 11 additions (0.15.0)

- **JPEG decode** (`image "photo.jpg"`, pure Tok, no
  deps): baseline DCT SOF0/SOF1, 8-bit, Huffman entropy
  (DHT canonical tables, DC prediction, AC run/size,
  DRI/RSTn restarts, FF00 stuffing), DQT 8/16-bit,
  dequantize + separable fixed-point integer IDCT,
  sampling 1..4 per axis with nearest chroma upsampling,
  interleaved + single-component scans. Colour: grey,
  YCbCr, RGB (Adobe APP14 transform 0 or R/G/B ids),
  Adobe YCCK/CMYK. Same RGBA pool/limits as PNG
  (1024/side, 64 images, 524288 px, 8 MiB file), opaque
  alpha, fit/scale/draw-list/HTML/wgpu path unchanged.
  Progressive support was introduced in Round 16; arithmetic/lossless/
  12-bit/hierarchical are line-numbered compile errors. No colour
  management; nearest chroma (EXIF orientation was introduced in Round 20);
  (libjpeg fancy upsampling differs by a few levels on
  subsampled edges). Example `examples/round11.tui`.
  Tests: core 560 -> 575.

## Round 12 additions (0.16.0)

- **Draw-list auto-diff** (tokui-wgpu): `diff_dirty(old,
  new) -> FrameDiff { rects, full, changed_ops,
  dirty_area }` computes disjoint dirty rects for
  `paint_dirty` so hosts stop hand-tracking changes.
  Prefix/suffix trim + indexwise middle; effective op
  bounds include clip-stack context and 1px AA pad;
  atlas/image identity changes dirty their glyph/blit
  users; viewport change = full repaint; identical =
  empty. Overlapping bounds merge to bounding boxes
  (auto-diff may grow repaint area, unlike
  `coalesce_dirty`); >64 rects or >60% area collapses
  to full. Conservative-sound, not exact-minimal (no
  LCS; insertions dirty shifted bounds). `op_bounds`
  exposed. Example `examples/round12.tui`. Tests:
  tokui-wgpu 11 -> 13 headless; target-device HD 4600 validation
  still pending, explicit CPU fallback unchanged.

## Round 13 additions (0.17.0)

- **CPU region repaint** (Tok core, C ABI, Rust crate):
  `tu_dirty_reset/add/count` stage up to 64 dirty rects
  (staging clears on compile/parse_tdl; non-positive
  size rejected), `tu_paint_dirty()` repaints only those
  regions of the retained framebuffer — clear to
  transparent, replay intersecting paint ops in order
  scissored to clip-stack ∩ dirty, ops outside never
  dispatched, pixels outside untouched. Same contract
  as tokui-wgpu `paint_dirty`, fed by the same
  `diff_dirty` rects: draw list must repaint the region
  fully; exact-cover coalescing only (contained drop,
  edge-sharing merge, never grows cleared area);
  still-overlapping rects return -1 with nothing
  painted; empty staging returns 0; success returns
  paint-op dispatches. `tu_paint_region(x,y,w,h)` is
  the one-rect form; fully-outside rects are no-ops.
  C: `tokui_dirty_*`/`tokui_paint_dirty`/
  `tokui_paint_region`. Rust: `Tokui::paint_dirty(&[(x,
  y,w,h)])`/`paint_region` -> `Result<usize,
  Error::DirtyRects>`. Example `examples/round13.tui`.

## Round 14 additions (0.18.0)

- **Declarative children-block syntax** (runtime
  prelude): `embed "card.tui" key=card title="Hi" {
  slot header { label "H" id=head } label "default"
  slot footer { button "ok" id=ok } }` — an embed node
  may carry a block; top-level content is the default
  slot (`children`), top-level `slot name { ... }`
  blocks are named slots (bare `slot { ... }` also
  feeds the default). Same semantics as `ui.embed`
  children/slots props: slot source expands/namespaces
  as the parent's, ids route to the parent, child
  splices via `ui.slot()`/`{{slot:name}}`, state
  survives re-renders by key, block content re-renders
  with the parent template. The block wins over
  same-named children=/slots props; an empty block
  leaves the child's fallback; a repeated slot name
  replaces the earlier block. Nested declarative embeds
  with their own blocks work inside slot content;
  braces inside strings/comments do not end the block.
  An unclosed block renders a visible error panel in
  place (siblings keep running). Demo
  `runtime/demo/children-demo.js` + `card.tui`;
  example `examples/round14.tui`. Tests: runtime
  imports 26 -> 33; core 595. Known limitations: slot blocks
  are top-level
  only inside the children block (a `slot` word nested
  in a container is literal source), no scoped-slot
  props yet (Round 15).

## Round 15 additions (0.19.0)

- **Scoped slots** (runtime prelude): a child passes
  data into the parent's slot content per occurrence:
  `ui.slot("row", fallback, {item: name, index: i})`,
  `ui.slot("row", scope)`, `ui.slot(scope)` (default),
  `ui.slot(null, fallback, scope)`. The parent's
  children/slots source or children-block content reads
  `{{item}}` / `{{index}}` / `{{owner.name}}`
  placeholders, substituted like `{{prop}}` (escaped
  inside strings, raw token outside, scalars only,
  unknown names stay visible, dotted lookup walks plain
  objects; `{{prop}}` gained dotted lookup too).
  Substitution happens before the source expands/
  namespaces as the parent's, so scoped ids
  (`id=pick-{{index}}`) stay the parent's and route
  there. Each `ui.slot` call during the child's
  template render is one occurrence with its own scope
  and fallback (lists splice per row); scopes reset
  each render. Demo `runtime/demo/scoped-demo.js` +
  `rows.{tui,js}`; example `examples/round15.tui`.
  Tests: runtime imports 33 -> 39. Known limitations: static
  `.tui` `{{slot:name}}` carries no scope (needs the
  child's JS template), scope values are scalars (no
  functions/objects rendered), `ui.slot` outside a
  template render has no occurrence to bind to.

## Round 16 additions (0.20.0)

- **Progressive JPEG** (pure Tok): SOF2 in addition to
  SOF0/SOF1. Spectral-selection and successive-
  approximation scans: DC first (prediction diff
  shifted by Al) / DC refinement (one bit per block,
  added at Al), AC first (run/size of the Al-shifted
  coefficient, EOBRUN for zero bands, ZRL), AC
  refinement (new coefficients at magnitude 1<<Al
  after skipping still-zero coefficients, correction
  bits for nonzero coefficients passed over, EOBRUN
  blocks consume correction bits only). Restart
  markers reset prediction + EOBRUN per scan; DHT/DQT
  may be redefined between scans; DC scans need only
  the DC table, AC scans only the AC table. AC scans
  are single-component (Ss..Se in 1..63); a component
  with no DC scan at EOI is a truncated-frame error.
  Coefficients accumulate in per-component i32 planes
  on the MCU-padded block grid (limit 4,194,304 entries)
  and dequantize + IDCT once at EOI into the same
  planes/pool as baseline. Grey, 4:4:4/4:2:2/4:2:0/
  4:1:1, Adobe CMYK/YCCK all decode; nearest chroma
  upsampling as baseline. Example
  `examples/round16.tui` (art embedded by
  `make_round16_image.py`). Tests: core 595 -> 602
  (libjpeg progressive fixtures: 444/420/grey/restart/
  CMYK + the Round 11 progressive file, truncated-
  progressive error). Known limitations: arithmetic/lossless/
  12-bit/hierarchical still line-numbered errors; EOI
  required (a progressive file cut after its last scan
  is an error, unlike baseline's early-complete break).

## Round 17 additions (0.21.0)

- **Chrome prototype seam** (runtime demo, contract
  `docs/chrome-seam.md`): `runtime/demo/chrome.{tui,js}`
  is a pure-view browser chrome — horizontal tabs,
  address draft editing, vertical icon-only bookmark
  dock (tooltip title+desc, hide/show, edit/save with
  remove/add), loading label+progress, page slot.
  Host owns tabs/history/bookmarks/page/loading and
  answers intent callbacks (`onTab`, `onNavigate`,
  `onBookmark`, `onNav`, ...) via `setProps`.
  Demo host simulation `chrome-demo.{js,tui}`;
  example `examples/round17.tui`. Tests: runtime
  imports 39 -> 48. **Not Pluto**: the Pluto bookmark dock remains a
  prototype and is not integrated; no Pluto code is modified by this
  component. Known limitations: 12
  tab/bookmark dispatch limit, no favicon fetch,
  delayed dock tooltips ellipsize natively (HTML
  full text),
  loading overlay is host-composited paint.

## Round 18 additions (0.22.0)

- **Target-host validation preparation** (`hosts/proof/`): script and
checklist per pending validation (Linux/HD 4600 wgpu, macOS, Windows,
Android NDK, iOS SDK), with prerequisites listed first, compile-only
checks labelled and opt-in, a final assessment line, and software-GPU
and signing/aarch64 blockers reported by name. Example
`examples/round18.tui`;
  static suite `hosts/tests/test_proof_prep.py`
  36/36 (does not claim host validation). Tests: core 602 -> 605.
  Known limitations: no target host is available in the test
  environment; each target-device validation remains pending and is
  provided as a single command.

## Round 19 additions (0.23.0)

- **Table `rowspan=0`** (HTML span-to-end): covers every
  remaining row of the cell's contiguous head/body
  section (head stops at body; body to the last row).
  Authored 0 is kept for HTML (`rowspan="0"` emitted);
  `table_place` resolves effective span `n_erspan` for
  placement/heights/paint/hit/sort. Never overflows or
  crosses sections by construction; range is now
  `0..12`, non-cell rowspan=0 errors. Sort pins a
  rowspan=0 body group last (spans to end by
  definition); earlier groups sort normally. Example
  `examples/round19.tui`. Tests: core 605 -> 614,
  Tok lib 147 -> 149. Known limitations: contiguous sections
  only (interleaved head rows are separate sections).

## Round 20 additions (0.24.0)

- **EXIF orientation** at JPEG decode: APP1 TIFF IFD0
  tag 0x0112, 1..8, II/MM, bounds-checked; pool pixels
  are displayed-order and image size is displayed size
  (5..8 swap w/h), baseline + progressive. Malformed/
  out-of-range/XMP APP1 ignored (as stored, no error);
  first valid Exif wins. Example `examples/round20.tui`
  (stored 96x64 + EXIF 6 -> 64x96). Tests: core
  614 -> 629 (8 orientations full-buffer, BE, ignored
  cases, first-wins). Known limitations: IFD0 only, PNG eXIf
  not read, no colour management (unchanged).

## Round 21 additions (0.25.0)

- **PNG `eXIf` orientation**: bare TIFF payload before
  IDAT, shared `exif_orient` parser with JPEG APP1
  (IFD0 0x0112, 1..8, II/MM, bounds-checked), same
  displayed-order pool write / displayed size (5..8
  swap). Malformed, out-of-range, late (after IDAT)
  or second eXIf is ignored, never an error; first
  valid wins. Example `examples/round21.tui` (stored
  96x64 + eXIf 6 -> 64x96). Tests: core 629 -> 644.
  Known limitations: IFD0 only, no colour management (unchanged).

## Round 22 additions (0.26.0)

- **Area-average downscale** (CPU reference painter):
  bilinear on a down axis integrates the dst pixel's
  exact src footprint — fractional edge weights,
  separable with an upscale axis's 2 bilinear taps,
  premultiplied, clamped to the src crop so cover
  never bleeds. Nearest, 1:1 and pure upscale are
  byte-identical to before. **wgpu**: bilinear image
  textures upload a CPU-generated premultiplied mip
  chain (`mip_chain`, box 2x2, floor-halving dims;
  cache accounting includes mip bytes), linear sampler
  mips via shader derivatives; nearest binds a
  base-level-only view + lod clamp 0, atlas stays
  single-level. When no adapter is available, a typed error is reported
  explicitly and the CPU painter is used; software rendering is never
  selected silently.
  Example `examples/round22.tui`. Tests: core
  644 -> 651, tokui-wgpu 13 -> 14 (mip chain headless;
  adapter tests assert the explicit fallback in the test environment).
  Known limitations: GPU mip is the standard approximation of
  the CPU exact average (odd dims fold, crop-edge mip
  texels may include just-outside-crop pixels); HD 4600
  rendering validation remains pending (Round 18 script).

## Round 23 additions (0.27.0)

- **GIF decode** (pure Tok): GIF87a/89a, LZW with
  dictionary growth to 12-bit and clear codes,
  global/local palettes, interlace row order,
  graphic-control transparency + disposal (0/1 leave,
  2 clear rect to transparent, 3 restore pre-frame
  canvas), comment/plain-text/application extensions
  skipped, NETSCAPE2.0 loop count. The canvas is the
  logical screen, transparent at start, frame rects
  clipped to it; palette bytes are sRGB as-is (no
  colour management, unchanged).
- **Animation by clock**: the frame covering
  `tu_time()` at compile time is the decoded image
  (CLI `--time MS` sets the clock before compiling).
  Delay 0/1cs clamps to 100ms (browser rule). Past
  the end, an infinite loop wraps (`target % total`,
  re-composited from blank), a finite loop holds the
  final frame. Later frames are counted, not
  composited, once the selected frame is found, so
  `tu_image_frames(i)` / `tu_image_duration(i)` (one
  loop, ms) / `tu_image_loop(i)` (-1 once, 0 forever,
  n repeats; stills 1/0/-1) always report totals —
  Tok/C/Rust (`image_animation`). A host animates by
  recompiling when the frame changes; `tu_set_time`
  alone does not re-decode (known limitation).
  Example `examples/round23.tui`.
  Tests: core -> 673 (LZW noise full-buffer,
  interlace+local palette, transparency composite,
  disposal 2/3, time/loop selection, corrupt-file
  errors, example), Tok lib 149 -> 152 and C 62 -> 65
  (shared with Round 24 checks). Known limitations: frame/
  logical limits 1024px, 4096 frames, 8 MiB file (same
  image limits); disposal 2 clears to transparent, not
  the logical-screen background colour.

## Round 24 additions (0.28.0)

- **Accessibility tree export**: `tu_a11y_json()`
  (Tok), `tokui_a11y_json()` (C), `Tokui::a11y_json`
  (Rust), CLI `--a11y OUT.json`. Format
  `{"format":"tok-ui-a11y","version":1,"viewport":
  [w,h],"root":{...}}`; each node carries `kind`,
  `role` (role= wins, else the HTML default extended
  to native kinds: window/button/textbox/switch/
  combobox/option/treeitem/columnheader/...), `name`
  (aria= wins, else text/placeholder/alt/icon name,
  Slider/Progress/Loading/Avatar defaults as HTML),
  `id` when present, laid-out `bounds`, `states`
  (disabled/focused when set; checked/selected/
  expanded/multiline explicit where meaningful),
  `value_now/min/max` for slider/determinate
  progress, text `value` for input/textarea/select,
  heading `level:2`, table-cell `row/col/colspan/
  rowspan`, and `children`. Select options report
  the combobox bounds (popup anchor). Decorative
  spacers and unlabelled icons are omitted;
  hide-under/over-hidden nodes, closed-tree subtrees
  and unopened triggered context menus are pruned.
  Root is `null` after parse_tdl/composite (no node
  tree). Example `examples/round24.tui`
  (+ `round24-a11y.json`).
  Tests: core -> 679 (header/root, roles+states,
  select+options, textbox value + pruning,
  tree/table/disabled, example). Known limitations: static
  snapshot per compile (host re-exports after state
  changes; no live regions or focus events yet),
  layout groups stay in the tree (host may flatten),
  virtual-list off-window items keep their laid-out
  bounds as authored.

## Round 25 additions (0.29.0)

- **APNG decode** (pure Tok, over the Round 5 PNG
  decoder): `acTL`/`fcTL`/`fdAT` with sequence-number
  validation, frame rects inside the canvas, every
  IHDR colour type/depth/interlace per frame (palette
  and tRNS included), split IDAT/fdAT data chunks,
  ancillary chunks between data chunks skipped.
  `fcTL` before `IDAT` makes the IDAT stream frame 0;
  otherwise the default image is a poster, never part
  of the animation (and not decoded). Blend SOURCE
  replaces including alpha, OVER is source-over;
  dispose 0 leave / 1 clear frame rect to transparent
  / 2 restore the pre-frame canvas. `eXIf` orientation
  applies once to the composited canvas.
- **Animation by clock**, the Round 23 seam: frame
  covering `tu_time()` at compile (CLI `--time`),
  delay num/den seconds (den 0 reads as 100, a 0ms
  delay clamps to 100ms), `num_plays` 0 wraps forever,
  n plays then holds the last frame.
  `tu_image_frames/duration/loop` report totals in
  GIF loop terms (loop = plays-1, 0 forever); draw-list
  JSON images carry `frames`/`duration`/`loop`
  additively (`.tdl` unchanged — pixels are already
  the selected frame). Frames after the selected one
  are chunk-validated but not decoded (GIF parity).
  Example `examples/round25.tui`.
  Tests: suite 679 -> 702 (time/wrap/metadata, finite
  plays, poster, OVER/SOURCE, dispose 0/1/2, palette
  + delay clamp, corrupt sequence/rect/count/dispose,
  example), Tok lib 152 -> 153, C 65 -> 66.
  Known limitations: advance by recompile at a new clock time
  (unchanged seam), 4096-frame limit, no colour
  management (unchanged).

## Round 26 additions (0.30.0)

- **Colour-management seam**: the image pool is sRGB;
  every painter (CPU/wgpu/canvas/HTML) is unchanged.
  PNG precedence at decode: `iCCP` (kind 3, profile
  reported, not applied; the `gAMA`/`cHRM` fallback
  conversion runs when present, as PNG intends) >
  `sRGB` chunk (kind 1, identity, rendering intent
  reported) > `gAMA`/`cHRM` (kind 2, converted) >
  nothing (kind 0, assumed sRGB; GIF/PPM/PAM always
  kind 0, JPEG APP2 `ICC_PROFILE` is kind 3).
  Conversion is integer fixed point: decode LUT
  (gAMA 0.45..0.46 reads as the sRGB TRC, other gAMA
  a pure power, cHRM-only defaults to 0.4545),
  optional cHRM primaries matrix to linear sRGB
  (Q12; grey stays neutral, gamma only), sRGB encode
  LUT. Q16 log2/exp2 series, within +-3/255 of the
  float reference in tests. Alpha untouched; APNG
  converts once after compositing. Malformed or late
  (after PLTE/IDAT) colour chunks are ignored, first
  valid wins — the eXIf policy, never an error.
- **Queries**: `tu_image_colour/gamma/intent` Tok,
  `tokui_image_colour/gamma/intent` C,
  `Tokui::image_colour` Rust; draw-list JSON images
  carry `colour`/`gamma`/`intent` additively.
  Gamma is gAMA x1000 (0 = none), intent 0..3
  (-1 = none; out of range colour/gamma -1, intent
  -2). Example `examples/round26.tui` (sRGB / linear
  / Display P3 panels match after conversion).
  Tests: suite 702 -> 715 (linear gAMA, sRGB identity
  + precedence, P3 cHRM, sRGB-primaries identity,
  iCCP fallback, bad gAMA, grey neutral, APNG
  convert, JPEG ICC, example panels match), Tok lib
  153 -> 154, C 66 -> 67. Known limitations: ICC profiles are
  not applied (no profile parser yet — kind 3 tells
  the host), no Bradford chromatic adaptation (a
  non-D65 white point shifts), 16-bit samples still
  keep the high byte before conversion.

## Round 27 additions (0.31.0)

- **ICC matrix profiles applied at decode** (kind 4):
  PNG `iCCP` profile inflated in Tok (soft failure —
  a malformed profile is ignored like a malformed
  colour chunk, never a compile error), JPEG APP2
  `ICC_PROFILE` segments reassembled in sequence
  order (out-of-order/over-limit keeps kind 3). Header
  must be `acsp`, RGB space, XYZ PCS, `mntr`/`scnr`
  class; tags rXYZ/gXYZ/bXYZ (XYZType s15Fixed16)
  and rTRC/gTRC/bTRC (`curv` identity/gamma/table,
  `para` types 0..4). Per-channel TRC to linear,
  matrix through Bradford D50->D65 into linear sRGB
  (Q12, an sRGB profile resolves to identity), sRGB encode
  LUT; alpha untouched; APNG converts once after
  compositing. Header rendering intent reported via
  `tu_image_intent` when no sRGB chunk takes precedence.
  Profile limit 1 MiB.
- **Fallbacks stay kind 3**: LUT-only (A2B) profiles,
  CMYK/grey colour spaces, grey PNGs carrying an RGB
  profile, malformed/truncated profiles — PNG then
  runs the Round 26 gAMA/cHRM fallback, JPEG keeps
  pixels as stored. The matrix path is the
  relative-colorimetric rendering regardless of the intent declared in
  the header (no per-intent LUTs).
  Example `examples/round27.tui` (sRGB / P3-ICC /
  linear-ICC panels match, max diff 3/255).
  Tests: suite +12 (P3 para, sRGB identity, curv
  identity/gamma/table, LUT/CMYK/malformed/grey
  kind 3, JPEG split + out-of-order APP2, example),
  Tok lib +1, C +1.

## Round 28 additions (0.32.0)

- **Animation live advance**: animated images
  (GIF/APNG, frames > 1) retain their source bytes
  in a static 8 MiB pool at compile. `tu_set_time`
  re-decodes a retained image in place when the
  clock leaves the interval its pooled frame covers
  (forwards, backwards, across loop wraps; a
  finished finite loop holds its last frame
  forever). The new frame decodes past the pool end
  and copies back over the old pixels, so draw ops,
  layout and image indices never move; a failed
  re-decode or missing pool headroom keeps the old
  frame. `tu_image_frame(i)` Tok /
  `tokui_image_frame` C / `Tokui::image_frame` Rust
  reports the pooled frame index (0 stills, -1 out
  of range). CLI `--time` is unchanged (set before
  compile; the post-compile set is inside the frame
  interval and free).
- Example `examples/round28.tui` (`--time 500`:
  GIF + APNG frame 2 of 4). Tests: suite +2
  (example, clock selects), Tok lib +5 (frame walk
  0->2->wrap 1->back 0 with painted-pixel equality,
  APNG advance), C +4, Rust frame walk asserts.
  Known limitations: sources over the retained-pool budget
  hold their compiled frame (advance by recompile,
  the old seam); `.tdl` images are not retained.

## Round 29 additions (0.33.0)

- **Text shaping / bidi seam**: UTF-8 everywhere text
  measures. Cells, not bytes: combining marks /
  variation selectors / ZWJ+next 0, East-Asian wide +
  emoji 2, else 1 (U+25CF dot = 1 cell). Wrap and
  ellipsis break on cluster boundaries (base + marks
  + ZWJ chain = one cluster, one painted glyph);
  invalid bytes 1 cell each, never a crash. Base
  direction: `dir=ltr|rtl|auto` prop (split keeps
  `dir=row|col`), else first strong character
  (Hebrew/Arabic blocks RTL; Latin/Greek/Cyrillic/
  CJK LTR). RTL text right-aligns unless `align=`
  says otherwise and paints in visual order — a
  UAX#9 seam (directional runs, neutrals/digits
  attach to agreeing neighbours else base, RTL runs
  reversed, run order reversed under an RTL base).
  Scene text ops carry `dir:"rtl"` additively; HTML
  emits `dir="rtl|ltr"` + `[dir=rtl]` CSS (browser
  does full shaping); a11y JSON carries `dir`.
  Queries: `tu_text_cells(s)`, `tu_text_dir(s)`
  (1 RTL / 0 LTR), `tu_text_visual(s)` Tok/C/Rust
  (`text_cells`/`text_is_rtl`/`text_visual`).
  Example `examples/round29.tui`.
  Tests: suite 740 -> 753, Tok lib 160 -> 164,
  C 72 -> 74. Known limitations: no OpenType shaping (Arabic
  joining, ligatures, kerning) and Tok Mono has no
  non-ASCII glyphs yet, so clusters paint one
  placeholder glyph natively — hosts with a suitable font shape from
  scene text + dir. Caret/selection
  indices remain byte indices into value=.

## Round 30 additions (0.34.0)

- **Live events**: a 64-entry ring queue with
  monotonic seq, drained by the host
  (`tu_event_count/kind/seq/source/target/text/
  assertive/clear` Tok/C/Rust `events()`).
  Drag session emits drag-start, drag-over (only
  when the accepting target changes), drop,
  drag-cancel, reorder. `tu_focus_set(i)` records
  host focus (focus-order index, -1 clears) and
  queues focus; `tu_focus_current()` reads it.
  `live=polite|assertive|off` marks a live region
  (HTML `aria-live`, a11y JSON `live`);
  `tu_announce(id, text)` queues announce (the
  node's assertiveness wins, unknown id = polite)
  and sets `tu_live_text/assertive`. Queue clears
  on compile; seq keeps counting. HTML: drag script
  dispatches `tokui-drag-start/over/cancel` beside
  `tokui-drop` and speaks drag state into an
  injected aria-live region (keyboard pick-up too).
  Example `examples/round30.tui` (+ a11y json).
  Tests: suite 753 -> 764, Tok lib 164 -> 169,
  C 74 -> 76. Known limitations: only the latest announce
  text is retained; no OS accessibility bridge
  in-tree — the host drains the queue into one.

## Round 31 additions (0.35.0)

- **WebP lossless (VP8L) decode, pure Tok**: RIFF
  chunk walk (simple VP8L + VP8X containers, unknown
  chunks skipped, first ICCP/EXIF kept); VP8L header
  (version 0, side limit 1024, shared 524,288-pixel
  pool limit); all four transforms (predictor 14
  modes, cross-colour, subtract-green, colour-
  indexing with bundling + delta palette), inverse
  in reverse stream order; entropy-coded images
  with meta prefix codes (limit 128 groups), colour
  cache (1..11 bits), LZ77 length/distance codes +
  plane-distance map; simple/normal prefix codes
  incl. the max-entries field (counts code-length
  entries). ICCP matrix profiles apply at decode
  (kind 4; unusable/oversized kind 3, pixels as
  stored); EXIF orientation honoured (bare TIFF or
  `Exif\0\0`). Draw JSON images gain `"format"`;
  `tu_image_format` (0 unknown/.tdl, 1 PNG, 2 JPEG,
  3 GIF, 4 PPM/PAM, 5 WebP, 6 APNG, 7 animated
  WebP since Round 34) +
  `tu_image_format_name`, Tok/C/Rust. Lossy VP8 is
  a line-numbered error. Example
  `examples/round31.tui` (art: pure-stdlib literal
  VP8L encoder `make_round31_image.py`, also opens
  in browsers). Tests: suite 764 -> 780, Tok lib
  169 -> 170, C 76 -> 77 (fixtures libwebp-encoded,
  pixel-exact).

## Round 32 additions (0.36.0)

- **OS a11y bridge seam**: `tu_a11y_bridge_json(
  platform)` for `"atspi"` / `"uia"` / `"ax"` /
  `"generic"` (unknown falls back to generic, echoed)
  exports `{format:"tok-ui-a11y-bridge", version:1,
  platform, viewport, root, events}`. Nodes carry
  stable id (`id=` or `n<node>`), node index, kind,
  tok role, `platform_role` (mapping table;
  `tu_a11y_platform_role` query; custom `role=`
  passes through), name, bounds, states (disabled/
  focused/checked/selected/expanded/multiline),
  value fields, heading level, dir, live, supported
  `actions`, children — same pruning as Round 24.
  Queued live events translate to platform event
  names beside the tok kind/seq/source/target/
  assertive (announce text = latest, as Round 30).
  CLI `--a11y-bridge OUT [--a11y-platform NAME]`
  (default atspi; bad name exits 2).
- **Actions in**: `tu_a11y_action(id, action)` —
  press (button/tab/item/select; checkbox/radio/
  toggle press toggles), toggle (radio selects in
  its name group), select, expand/collapse,
  increment/decrement (slider +-10, clamp 0..100),
  focus; `tu_a11y_set_value(id, text)` — textbox
  text, slider decimal, select by option name.
  Mutations repaint and queue activate (press) /
  state (rest) / focus events. False for unknown
  id, disabled node, unsupported action. Tok/C/Rust.
  Example `examples/round32.tui` +
  `round32-bridge.json`. Tests: suite 780 -> 796,
  Tok lib 170 -> 179, C 77 -> 81. Known limitation: the seam
  is the mapping + actions contract; AT-SPI D-Bus /
  UIA COM / AX ObjC calls, object lifetimes and
  threading stay host-side.

## Round 33 additions (0.37.0)

- **Non-ASCII glyphs**: glyph key = codepoint
  (precomposed/symbol) or 0x110000 + base*16 + mark
  (composed cluster); atlas paints via
  `glyph_bit_key`. Latin-1 letters decompose to
  ASCII base + mark (1 grave, 2 acute, 3 circumflex,
  4 tilde, 5 diaeresis, 6 ring, 7 cedilla, 8 macron,
  9 breve, 10 caron, 11 double-acute, 12 ogonek,
  13 slash, 14 stroke, 15 dot-above) drawn in the
  cell headroom (capital marks rows 0..2 of the
  canonical 10x20 cell, x-height rows 3..5, cedilla/
  ogonek below baseline); Latin Extended-A via
  NFD-derived base/mark tables + ligature/special
  letters (AE/OE/IJ/thorn/sharp-s/eng/long-s/dotless
  i/kra). Symbols procedural in canonical coords:
  currency, (c)/(r)/TM, fractions/superscripts,
  guillemets, inverted !/?, section/pilcrow, degree/
  plus-minus/divide, dashes/quotes/ellipsis/bullet,
  daggers/per-mille, arrows, check/cross, star/
  heart/suits, shapes, infinity/not-equal/leq/geq/
  approx. Combining marks U+0300/0301/0302/0303/
  0304/0306/0307/0308/030A/030B/030C/0327/0328/0338
  compose onto the cluster base (first known mark
  wins); unknown clusters keep the 127 placeholder.
- **Shaping seam**: `tu_glyph_supported(cp)`,
  `tu_text_missing(s)`, `tu_text_shape(s)` ->
  `{format:"tok-ui-shape",version:1,dir,cells,
  missing,clusters:[{off,len,cp,cells,dir,glyph:
  native|placeholder,joining:none|isolated|initial|
  medial|final,ligature:bool}]}` (joining from
  Arabic-script dual/right-joining neighbours,
  ligature = fi/fl/ff start). Tok/C/Rust
  (`glyph_supported`/`text_missing`/`text_shape`).
  Example `examples/round33.tui`. Tests: suite
  796 -> 808, Tok lib 179 -> 183, C 81 -> 83.
  Known limitation: no OpenType GSUB/GPOS; Greek/Cyrillic/
  CJK/Arabic/Hebrew glyphs remain placeholders, with
  counted missing; one mark per cluster.

## Round 34 additions (0.38.0)

- **Animated WebP (lossless frames)**: VP8X canvas
  (1..1024), ANIM background (BGRA) + loop plays
  (0 forever; `tu_image_loop` reports plays-1,
  APNG-style), ANMF frames (limit 256; x/y halved in
  the file, w/h/duration 24-bit, duration 0 clamps
  to 100ms; flags bit0 dispose-to-background,
  bit1 no-blend/overwrite, else alpha-over). Frame
  VP8L subchunk decodes via the shared
  `wp_decode_l` core; size must match the ANMF
  rect, rect must fit the canvas. The frame at the
  host clock composites (finite plays hold last,
  `dec_curframe/vfrom/vuntil` like GIF/APNG);
  retained source live-advances on `tu_set_time`.
  ICCP/EXIF apply to the composited canvas.
  Format 7 `webp-anim`. Lossy VP8/ALPH frame =
  line-numbered error when the clock needs it.
  Example `examples/round34.tui` +
  `make_round34_image.py` (PIL-verified 4 frames).
  Tests: suite 808 -> 820, Tok lib 183 -> 186,
  C 83 -> 85.

## Round 35 additions (0.39.0)

- **Greek + Cyrillic glyphs**: `cp_greek_cyrillic`
  coverage — Greek 902/904-906/908/910-912,
  913-937 (excl. 930), 940-974; Cyrillic 1025/1028/
  1030/1031, 1040-1103, 1105/1108/1110/1111,
  1168/1169. `script_bit` paints them: Latin
  lookalikes reuse the ASCII bitmap, the rest
  procedural strokes (`line_bit`/`ring_bit`) in
  canonical 10x20 coords; Cyrillic lowercase is
  the small-limit form except а/е/о/р/с/у/х/і/є.
  Tonos/diaeresis/breve precomposed letters go
  through `cp_decomp` with a script base; a
  combining mark on a Greek/Cyrillic base composes
  under key 0x120000+base*16+mark (ΐ/ΰ carry both
  diaeresis and acute). Example
  `examples/round35.tui`. Tests: suite 820 -> 830,
  Tok lib 186 -> 188, C 85 -> 86. Known limitation: no
  CJK/Arabic/Hebrew/Armenian/Georgian/polytonic.

## Round 36 additions (0.40.0)

- **OpenType seam**: `tu_ot_features()` ->
  `{format:"tok-ui-ot-features",version:1,
  features:[{tag,default,paint}]}` for liga/dlig/
  kern/frac/smcp/case/tnum/onum/zero;
  `tu_ot_feature_supported(tag)`;
  `tu_text_kern(a,b)` thousandths of a cell;
  `tu_text_ot(s, features)` ->
  `{format:"tok-ui-ot",version:1,features:[...],
  missing,clusters:[{off,len,cp,feature,subst,
  advance,kern_after,consumed,glyph}]}`. Feature
  string: comma/space tags, `-tag`/`tag=0` off,
  liga+kern default on. Ligatures ff/fi/fl/ffi/ffl
  substitute U+FB00..FB04 (painted natively),
  frac 1/4/1/2/3/4 -> U+00BC/BD/BE, smcp ->
  capital cp (Latin/Greek/Cyrillic), tnum/zero ->
  digit cp; dlig st, case punctuation and onum
  plan with subst 0 (host font supplies). Consumed
  clusters advance 0. Tok/C/Rust. Example
  `examples/round36.tui`. Tests: suite 830 -> 839,
  Tok lib 188 -> 193, C 86 -> 88. Known limitation: no
  GSUB/GPOS table parsing or font-file reading;
  kern is plan-only, native paint monospace.

## rustos UI R5-R60 additions (0.45.0-0.99.99)

- **R5 controls**: specified glyphs (rocket/square/
  double-ring/pixel-delete B) in wm-model descriptors,
  core native + HTML, both wgpu examples;
  `controlAnimation()` deterministic launch (360ms) /
  planet-orbit (1600ms loop) / pixel-dissolve (320ms)
  frames, reduced-motion resting/instant. Launch and
  dissolve action animation not yet integrated with a host.
- **R6**: `dock-visibility-model.js` (edge reveal, hide/
  reveal delay, pin, focused-window-overlap intelligent
  hide) + `window-switcher-model.js` (Alt-Tab MRU cycle
  commit/cancel). Pure JS ES5, caller-passed time.
- **R7**: `notifications-model.js` (priority queue/limits,
  TTL-while-visible expiry, actions, DND) +
  `clipboard-model.js` (dedupe/pin/limit/search, sensitive
  refused; history only, no OS clipboard claim).
- **R8**: `workspaces-model.js` (1-9 workspaces switch/
  move, tile halves/quarters/center/maximize, restore
  geometry, shortcut seam, limits/validation).
- **R9**: `shell-controller-model.js` (one dispatch interface over
WM/dock-visibility/switcher/workspaces/
  notifications, injected instances, fixed pointer/key
  precedence, focus/MRU/overlap sync, apply-rect +
  workspace-visibility intents; no host claim).
- **R10**: `tray-clock-model.js` (status priority/limit/
  overflow, battery/network/volume validation + derived
  states, pure epoch+offset clock, 6x7 calendar/week
  start, single popover).
- **R11**: `session-power-model.js` (lock/unlock host
  verifier seam, no auth claim, failure backoff, idle
  warn/lock/suspend, power confirm intents).
- **R12**: `screenshot-model.js` (region clamp/aspect,
  capture intent only) + `a11y-model.js` (scale/
  contrast/reduced-motion/focus-ring validation,
  presets, persist seam, paint tokens).
- **R13**: `launcher-grid-model.js` (frecency decay
  over a capped launch-event log, recent/frequent/
  suggested+pins, app-grid folders with explicit
  top-level order + paging, folder-aware search).
- **R14**: `files-ops-model.js` (sequential copy/move/
  trash/rename intent queue, root containment,
  conflict policies fail/skip/replace/rename-keep-both,
  progress, partial-aware undo/redo; no filesystem access).
- **R15**: `terminal-tabs-model.js` (tabs + split tree
  geometry/dividers, focus-direction, activity/bell/
  exit, plain-text scrollback search with match walk;
  spawn/close intents, host owns PTYs).
- **R16**: `settings-permissions-model.js` (categorised
  settings search + R3 validation, per-app permission
  ledger, ask-prompt queue allow/deny once/always,
  not-requested deny, audit; host enforces).
- **R17**: `media-player-model.js` (queue/play-next,
  repeat off/all/one, seeded deterministic shuffle,
  caller-tick position, seek clamp/fraction, rate,
  volume/mute; media intents, host decodes).
- **R18**: `calendar-model.js` (events, daily/weekly/
  monthly recurrence expansion, agenda/conflicts/
  search, reminder tick fire-once + per-reminder
  snooze; fixed tz offset, no DST/sync claim).
- **R19**: `contacts-messages-model.js` (contacts with
  validated unique handles, merge, threads/drafts/
  unread/badge-muted, send-state + capped retry;
  message-send intents, no service claim).
- **R20**: `software-store-model.js` (catalog/search,
  semver updates, dependency-first install/update/
  uninstall intent queue, progress, held updates,
  previous-version rollback seam; host fetches).
- **R21**: `gallery-model.js` (photo metadata, smart
  views/month buckets/search/paging, albums with
  cover, selection batch ops, soft trash + host
  delete intent, viewer/rotate; host owns files).
- **R22**: `notes-tasks-model.js` (notes pin/archive/
  search/trash, tasks lists/priority/due buckets/
  recurrence/reminder tick, quick-capture parser;
  host persists).
- **R23**: `weather-clock-model.js` (locations/fixed
  offsets, host forecast seam with units/staleness/
  throttled refresh intent, world clock day-offset/
  daylight, alarms/timer; no fetch/DST claim).
- **R24**: `browser-model.js` (generic tabs with
  back/forward stacks, pinned cluster, closed-tab
  reopen, omnibox unsafe-scheme refusal, bookmarks/
  folders, history/most-visited/suggestions, private
  excluded; not Pluto, host loads pages).
- **R25**: `maps-places-model.js` (saved places/
  collections, viewport/bounds, ranked search, nearby
  haversine/bearing, recents, route + location host
  seams; precise location/route never snapshotted).
- **R26**: `mail-model.js` (folders/threads/search/
  badge/batch, drafts, reply-all/forward prefill,
  attachment metadata limits, send-state queue with
  capped retry; no service claim, queued restores
  failed).
- **R27**: `health-activity-model.js` (daily aggregates
  replace-not-add, goals/streaks/averages, workouts,
  sleep efficiency, vitals range validation + trend,
  throttled sync seam; no sensor/medical claim).
- **R28**: `finance-budget-model.js` (accounts,
  integer-cent income/expense/transfer + splits,
  host import dedupe by externalId, month summary,
  category budgets + forecast, recurring due tick
  fire-once, savings goals; no bank claim).
- **R29**: `camera-capture-model.js` (host device/
  permission seam, mode/flash/torch/zoom/exposure/
  resolution/aspect/timer settings clamped to the
  device, tap-focus, photo countdown + video
  pause/resume/limit auto-stop, recent captures;
  permission + live state never restore, no camera
  or location claim).
- **R30**: `voice-recorder-model.js` (record/pause/
  level peaks, host save seam, library search/tags/
  trash/trim/export intents, playback speed/seek,
  transcription queue one-at-a-time with validated
  segments + capped retry; running work restores
  queued/interrupted, no mic/ASR claim).
- **R31**: `ebook-library-model.js` (ISBN-10/13
  checksum import dedupe by externalId/ISBN,
  collections, ranked search/sorts, download seam,
  reader progress + minutes-left pace, bookmarks/
  highlights, typography settings, daily goal/
  streak; downloading restores failed, host files).
- **R32**: `games-library-model.js` (library/
  collections/search, semver update detection,
  install/update/uninstall + launch/session playtime
  seams, achievements progress/secret/points,
  personal-best scores, throttled save-sync;
  installing restores failed, no store claim).
- **R33**: `document-editor-model.js` (blocks/styled
  runs, selection marks, split/merge, find/replace,
  comments, outline/stats, Markdown/HTML export seam,
  undo/redo; host owns files/rendering).
- **R34**: `spreadsheet-model.js` (sparse sheets, A1
  refs, safe formulas/ranges/functions with cycle and
  error values, copy/insert reference rewriting, sort,
  CSV in/out, undo/redo; host owns files).
- **R35**: `presentation-model.js` (layouts/elements/
  theme/notes/hidden/transitions, presenter skipping
  hidden + timed tick, undo/redo; host paints/presents).
- **R36**: `drawing-paint-model.js` (layer stack
  visible/locked/opacity/blend, strokes/shapes,
  hit-test, merge-down, flatten view, undo/redo; host
  paints pixels, no raster claim).
- **R37**: `code-editor-model.js` (files/tabs,
  cursor/selection edits, indent/comment/duplicate/
  move lines, find/replace, host diagnostics, outline,
  breakpoints/bookmarks, undo/redo; host owns disk/LSP).
- **R38**: `database-table-model.js` (typed tables,
  PK/unique/not-null/FK checks, filtered/sorted/paged
  query, aggregates/group-by, CSV in/out, transaction
  seam, read-only SQL intent guard, undo/redo; host
  owns storage, no SQL engine claim).
- **R39**: `pdf-viewer-model.js` (host-supplied page
  geometry/outline/text, navigation/zoom/rotation,
  search hits, annotations/bookmarks/form values,
  undo/redo; host parses/renders, no PDF claim).
- **R40**: `video-editor-model.js` (assets/tracks/
  clips in integer ms, overlap refusal, move/trim/
  split/snap, playhead/in-out/loop tick, transitions/
  effects, markers/cues, export/render seam, undo/
  redo; host owns media/render, no codec claim).
- **R41**: `audio-editor-model.js` (tracks/clips in
  integer ms, host-supplied waveform peaks with
  downsample + fade envelope, normalise/mix-peak
  clipping check, gain/pan/mute/solo, markers/labels,
  selection loop tick, record/level/export seams,
  undo/redo; host owns audio, no codec/DSP claim).
- **R42**: `scene-editor-model.js` (object hierarchy
  with cycle/depth refusal, transforms + grid/angle
  snap, materials/lights, selection, camera
  orbit/zoom/frame, keyframe interpolation sampling,
  bounds, import/export/render seams, undo/redo;
  host owns meshes/GPU, no geometry claim).
- **R43**: `chat-feed-model.js` (channels/members/
  roles, posts/threads/reactions/likes/polls,
  hashtags/mentions, edit/tombstone, report/hide
  moderation, mute/block filtering, unread, typing/
  presence expiry, drafts, send queue with capped
  retry, undo/redo; no service claim).
- **R44**: `password-vault-model.js` (metadata only:
  entries/folders/tags/search, host-reported
  strength/reuse/breach health + age/expiry views,
  lock/auto-lock/unlock backoff, audit log; secret-
  shaped fields are not accepted, reveal/copy/
  generate/import/export are host-crypto intents,
  snapshot always restores locked; no crypto claim).
- **R45**: `file-manager-model.js` (dual panes with
  tabs/history, host listings, sort/filter/search,
  range selection, bookmarks/places, transfer
  conflict preview + trash/rename/open intents;
  host owns filesystem, loading restores stale).
- **R46**: `system-monitor-model.js` (host samples/
  processes/services, history series, reset-safe
  network rates, threshold alerts hysteresis/
  cooldown, process tree/top, protected action
  intents; restored readings stale).
- **R47**: `network-wifi-vpn-model.js` (interfaces/
  default route, scan grouping, saved networks, VPN
  profiles + kill switch, usage/diagnostics;
  credentials refused, host owns radios/tunnels,
  connections restore disconnected).
- **R48**: `backup-sync-model.js` (jobs/schedules/
  retention, run queue/progress/ETA, restore points
  + prune plan, sync conflicts, restore intents;
  credentials refused, host owns storage, running
  restores interrupted).
- **R49**: `bluetooth-devices-model.js` (adapters/
  devices, scan session, pairing confirmation,
  preferences/auto-connect; PINs/passkeys refused,
  host owns radios, connections restore
  disconnected).
- **R50**: `display-monitors-model.js` (outputs/
  modes, logical-rect layout validation, staged
  mirror/extend, apply keep-changes revert window;
  host modesets, pending apply never restores).
- **R51**: `printers-scanners-model.js`
  (capabilities/trays/supplies, capability-validated
  print queue + scan jobs; host drivers/spooler,
  printing restores interrupted, queued held).
- **R52**: `a11y-assist-model.js` (magnifier rect
  maths, reader speech queue with assertive
  preemption, braille line, navigate intents;
  host/AT speaks, pending speech never restores).
- **R53**: `input-devices-model.js` (host input
  devices/preferences, layout catalog + active set/
  switching, keyboard/pointer/touchpad/pen/gamepad
  settings, chord bindings/conflicts, event view;
  host seat/keymaps, devices restore disconnected).
- **R54**: `sound-audio-model.js` (output/input
  devices/profiles, default fallback, master +
  per-app mixer effective dB/clipping, routing
  rules, speaker/mic tests; host drivers/mixing,
  devices restore unavailable, streams never).
- **R55**: `users-accounts-model.js` (metadata
  only: users/groups/sessions/policy/audit/health,
  create/delete/password intents host-prompt;
  secrets not accepted, sessions never restore,
  no auth claim).
- **R56**: `updates-firmware-model.js` (components/
  available updates, version ordering, check
  throttle, download/install power+signature gates,
  no cancel while flashing, rollback/reboot; host
  fetches/verifies/flashes, in-progress restores
  interrupted).
- **R57**: `storage-disks-model.js` (disks/partitions,
  usage/health, mount/format/partition gates, no
  cancel running format; host owns block devices,
  encryption secrets refused).
- **R58**: `virtualization-model.js` (VMs/containers,
  capacity/overcommit, lifecycle, port/share
  conflicts, snapshots, autostart plan; host owns
  hypervisor/runtime, guest secrets refused).
- **R59**: `remote-desktop-model.js` (sharing policy,
  approval permission-subset, invite expiry, saved
  hosts/connect/transfer gates; host owns transport
  and auth, credentials/codes refused, sharing
  restores off).
- **R60**: `model-registry-model.js` (R1-R60 index,
  catalog/tree/docs consistency audit, 1.0 readiness
  checklist). Assessment: not ready for 1.0.0. Host integration,
  target-device validation, and an API-stability commitment remain
  pending. The packed version encoding cannot represent 0.100.0, so
  0.99.x patch releases remain in use pending a maintainer decision.
- **0.99.5-0.99.99 patches**: snapshot/restore for
  dock-visibility/screenshot/window-switcher/shell
  controller, then apps/dock/notifications/
  workspaces/wm (asymmetry closed; wm.restore(snap)
  by argument type, restore(id) un-minimize);
  intent-registry.js (35 core types + all 775
  app/input/UI intents, auditSources completeness
  scan over 61 models + 4 input adapters + 80 adapter/UI files = 145 audited sources);
  version-compat.js + packed-encoding proposal
  (additive v2, no breaking change);
  runtime-host-harness.js (test environment prelude
  publishDock routing simulation, not the runtime
  host); view descriptors for windows/workspaces/
  clipboard; stress-harness.js (seeded 10k events,
  limits/checksum/restore round-trip);
  fuzz-harness.js (seeded snapshot/intent mutation,
  never-throw + fixed-point properties);
  descriptor-a11y-audit.js (focus order, names,
  ids, icons); i18n-catalog.js (fallback chain,
  plurals, coverage/audit); theme-tokens-editor.js
  (alternate-theme overrides, undo/redo, WCAG
  contrast audit, CSS/JSON export);
  keyboard-navigation.js (descriptor focus order,
  Tab/arrows/Home/End/Page/typeahead, trap +
  restore, surface memory, reconcile);
  drag-drop-surfaces.js (surface accept/effect
  negotiation, typed items, partial-accept transfer
  plans + inverse, keyboard pickup, expiry);
  undo-history.js (global serializable undo/redo,
  groups, coalescing, checkpoint, owner blockers);
  command-palette.js (registry+apps+settings ranked
  search, source prefixes, usage, action
  descriptors; host routes);
  gesture-touch.js (tap/double-tap/long-press/swipe/
  pan/pinch/rotate intents, palm rejection);
  pen-tablet.js (area/display mapping, pressure
  curves, tilt/eraser/buttons, stroke intents);
  gamepad-navigation.js (d-pad/stick grid focus,
  repeat/deadzone, remap, rumble requests);
  voice-control.js (host speech seam, no recording;
  phrase grammar, slot capture, confirmation,
  wake/push-to-talk posture);
  animation-timeline.js (easing/keyframes/direction/
  fill/iterations, reduced motion, caller clock);
  layout-constraints.js (linear constraints at
  required/strong/weak strength, hierarchical
  projection, named conflicts/overflow);
  data-grid.js (window virtualization, local stable
  sort/filter/selection, remote fetch to 10M rows,
  measured heights); form-wizard.js (named
  validators, gated/branching steps, async-check
  seam, password values never stored);
  chart-graph.js (series/axes/ticks/downsampling/
  stacking/pie, crosshair/zoom, data never
  snapshots); tree-outline.js (visible rows,
  keyboard/range selection, tri-state checks,
  filter, cycle-refused moves, lazy-load seam);
  rich-text-input.js (marked runs, pending marks,
  coalescing undo, IME composition, link
  allowlist); date-time-picker.js (civil-date
  maths, month grid, bounds/disabled/step,
  range swap, segment editing);
  color-picker.js (hex/rgb/hsl/hsv, preview/commit,
  alternate-theme swatches, WCAG contrast,
  eyedropper seam); emoji-symbol-picker.js (ranked
  search, skin tones, grid cursor, capped custom
  entries); font-picker.js (host families,
  missing-family fallback, typography validation,
  variable axes, CSS export, modular scale);
  icon-picker.js (alternate-theme gradient/orbit dot,
  full-colour vs symbolic style pinned by category,
  specified window-control glyphs, safe custom paths);
  menu-context.js (submenu trees to depth 4,
  toggle/radio/separator/header rows, typeahead,
  context target, flip/clamp placement);
  dialog-modal.js (capped stack + queue behind
  modal, only top interactive, focus trap/return,
  non-dismissible escape/backdrop refused,
  prompt/form validation, password values never
  stored); tooltip-popover.js (caller-clock
  show/hide delays, one tooltip, stacked popovers
  with actions, flip/clamp/arrow placement);
  tabs-accordion-carousel.js (tab activation modes/
  close survivor/reorder, single/multiple
  accordion, carousel loop/clamp + autoplay pause
  seams + swipe threshold);
  slider-range-stepper.js (step-grid snap/marks,
  preview/commit/cancel drag, dual-thumb min-gap
  clamp/push, stepper wrap/typed input/hold repeat);
  progress-spinner-skeleton.js (determinate percent
  + rate/ETA, indeterminate, complete/error once,
  spinner show-delay/angle/reduced motion, skeleton
  blocks/shimmer/timeout);
  badge-avatar-presence.js (count/dot/text badges
  with display limit, initials + palette hash, image
  URI allowlist, presence expiry, group overflow);
  pagination-breadcrumb-stepper-nav.js (page window
  with boundary/sibling/ellipsis, resize anchor,
  breadcrumb truncation/navigate/append/pop, linear
  stepper gate/blocked/finish);
  toast-snackbar-queue.js (priority visible stack +
  queue, dedupe coalescing, caller-clock expiry,
  hover/focus pause, action, overflow drop,
  snackbar one-slot mode); rating-review.js
  (whole/half ratings, hover preview, toggle clear,
  validated review drafts, one helpful vote per
  voter, flag-hidden summaries/distribution);
  tag-chip-token-input.js (any/slug/email
  validators, normalisation + duplicate refusal,
  paste split with per-item verdicts, ranked
  suggestions, chip focus/two-step backspace,
  rename/move/clear, +N overflow);
  search-filter-sort-bar.js (debounced query, MRU
  history + suggestions, typed text/select/number/
  bool filters, sort toggle, saved views, pure
  stable apply over capped rows, nulls last);
  kanban-board.js (WIP-limited columns, cards with
  priority/labels/assignees/due/points, drag
  preview/drop, keyboard moves, archive, transient
  filter); timeline-activity-feed.js (newest-first
  capped entries, UTC day groups, caller-clock
  relative times, unread/pin, one reaction per
  actor/kind, kind/actor/query filter, cursor
  paging, pinned-aware eviction);
  map-pins-clustering.js (capped pins, centre/zoom
  viewport with antimeridian-aware bounds, zoom-
  scaled grid clustering + expansion, selection,
  category/query filter, fit-to-pins, haversine
  nearest); calendar-scheduler-drag.js (resource
  lanes, slot-grid snap, day/week ranges, daily/
  weekly repeat expansion, per-resource conflict
  naming, drag move/resize previews);
  gantt-project-timeline.js (day-grid tasks/
  milestones, fs/ss/ff/sf dependencies with lag,
  cycle refusal, auto-schedule cascade or named
  violations, CPM slack/critical path, baseline
  variance, drag previews); mind-map-graph.js
  (rooted tree, depth limit, reparent-cycle refusal,
  collapse, cross-links, tidy layout, keyboard
  navigation); flowchart-diagram.js (typed nodes
  on a snapped grid, labelled port edges,
  validation naming every problem, layered
  auto-layout, orthogonal routes);
  whiteboard-collaboration.js (no service:
  presence on the caller clock, sequenced cursors
  with stale-drop and local coalescing, follow,
  viewport, strokes/objects, expiring locks);
  spreadsheet-chart-pivot.js (capped rows, row/
  column fields, sum/count/avg/min/max, filters,
  sort/top-N/totals/percent-of, drill-down,
  chart spec, CSV/TSV export);
  terminal-multiplexer-panes.js (host seam:
  sessions/windows/panes, split tree + rects,
  directional focus, layouts, zoom, sync
  send-keys; never spawns/writes a PTY);
  debugger-ui.js (host seam: checked state
  machine, breakpoints, watches/evaluations by
  request id, stale-drop, env names only);
  profiler-flame-graph.js (no sampler: folded
  stacks, call tree, flame rects, zoom/search,
  top/hot path, baseline compare, export);
  git-ui.js (host seam: capped repos/changes/
  branches/commits/stashes, diff parse, stage/
  commit/branch/sync/stash intents, confirm-gated
  destructive acts, force-with-lease only,
  credentialed remotes refused, drafts snapshot,
  host state never); package-manager-ui.js (no
  package manager: capped catalog/sources,
  update compare, dependency-closure plan with
  conflicts/held/needed-by named, transaction
  state machine + monotonic host progress);
  log-viewer.js (no source: capped ring with
  eviction counted, JSON/level/syslog parse,
  stack continuations, secret redaction on
  ingest, level/source/query/time filter, follow
  pause, bookmarks, histogram, export, entries
  never snapshot); api-client.js (no HTTP:
  collections/requests/environments capped,
  {{var}} building, response assertions,
  secret-free history; credential values refused
  by name -- auth is a vault ref, secret headers/
  params/body/env values and credentialed URLs
  never stored, Set-Cookie dropped);
  markdown-editor.js (capped docs, deterministic
  block/inline parse, frontmatter, outline slugs,
  tasks, table/code/quote, diagnostics, edit ops
  with undo, scroll-sync block, HTML/text/TOC
  export; raw HTML escaped, unsafe URL schemes
  refused, derived blocks never snapshot);
  regex-tester.js (pattern/flags/subject limits,
  matches with groups/named/line-col, explain
  tokens, replace/split, library, assertion
  cases, JS/Python/Rust literal export;
  catastrophic shapes -- nested quantifiers,
  overlapping alternation, adjacent wildcards,
  backreferences -- refused before compile,
  subject/results never snapshot);
  json-xml-editor.js (own JSON/XML parsers with
  line/col errors, duplicate keys/attrs and
  mismatched tags named, tree rows, JSONPath/
  XPath subsets, JSON path edits with undo,
  pretty/minify/sort-keys, schema-lite
  validation, JSON<->XML conversion with losses
  named; DOCTYPE entities refused, predefined
  + numeric entities only, derived trees never
  snapshot); diff-merge-editor.js (LCS line
  diff with named cell limit, context hunks, word
  pairing, unified patch export + strict
  context-exact apply, three-way merge:
  one-sided changes auto-merge, overlapping
  changes are named conflicts resolved
  local/remote/base/custom; derived hunks never
  snapshot); hex-editor.js (capped byte documents
  from array/hex/latin-1 text, offset/hex/ASCII
  rows, overwrite/insert/delete/fill/xor with
  undo/redo -- resize refused unless opted in,
  overwrite past EOF refused -- byte/text search,
  data inspector: ints both endians, float32,
  entropy, CRC32/FNV-1a, printable strings,
  bookmarks, hexdump/hex/C-array/base64 export;
  derived rows/hits/inspector never snapshot,
  bytes do as hex); archive-manager.js (no
  decompression: host-fed entries validated --
  traversal/absolute/drive/backslash paths,
  symlink escape and duplicates flagged unsafe
  and barred from extract plans -- browse/filter,
  extract plans with overwrite policy and
  flatten-collision checks, create plans with
  named size estimate and split volumes,
  zip-bomb ratio guard, extract job fed by
  monotonic host progress; password values
  refused, vault ref only; metadata snapshots,
  job progress never does); disk-image.js (no
  mounting/burning: partition bounds/overlap/
  alignment validation, aligned free extents,
  dry-run partition plans -- boot/system/ESP
  partitions protected, shrink below used
  refused -- ISO9660 label/boot-catalog checks,
  mount/eject state with ISO always read-only,
  burn plan/job confirm-gated, system targets
  and undersized media refused, checksum
  verified on complete; metadata snapshots,
  mount/burn state never does);
  font-icon-asset-manager.js (no parsing/render/
  install: font library with weight/style/
  variable axes/coverage ranges/license and icon
  themes with per-size symbolic/full-color
  variants, duplicates refused, preview planning
  with missing codepoints and deterministic
  fallback chain, nearest icon size/variant,
  install plans -- system scope confirm-gated --
  CSS/fontconfig/icon-theme/manifest export with
  non-redistributable assets excluded and named,
  audit for missing sizes/variants, unknown
  licenses, basic-Latin gaps, oversize and
  naming; library snapshots, previews/findings
  never do); calculator-converter.js (own capped
  parser, no eval; domain errors named, unit
  table with affine temperature, host-fed currency
  rates refused when missing/stale, custom units,
  base conversion, tape/memory snapshot);
  translator-dictionary.js (host seam only;
  language/script/segmentation, placeholder and
  glossary checks on host results, pending queue
  timeout/cancel/retry, dictionary packs with
  exact/prefix/fuzzy lookup; pending/sensitive
  text never snapshots); qr-barcode.js (payload
  builders/parsers, EAN/UPC/ISBN/Code39 check
  digits, QR capacity version 1-10 + contrast
  render plan, EAN/UPC bars/SVG, host decode
  validation; Wi-Fi/otpauth secrets redacted or
  refused); clipboard-ocr-queue.js (host seam
  only; image refs queue with priority/dedupe/
  concurrency, preprocessing plan, block/bbox/
  confidence validation, cleanup, entities,
  redaction; text snapshots only on keepText);
  rss-feed-reader.js (host seam; canonical-URL
  dedupe, refresh plan + backoff, ingest/read/
  retention, OPML in/out; private feeds
  metadata-only, needsUrl); podcast-audiobook.js
  (host seam; shows/books, monotonic chapters,
  caller-clock playback + sleep timer, queue,
  download budget; restored player paused,
  downloads needsHostCheck); video-call-meeting.js
  (host seam; recurrence, join plan, roster/
  waiting room, tile layout, recording consent,
  quality grade; passcodes refused, chat
  keepChat-only, needsRejoin);
  screen-recording-stream.js (host seam; sources
  with sensitive refused, scene bounds, record
  clock/markers/finalize, stream ladder/health;
  stream keys refused, live state restores
  interrupted); shopping-cart.js (host seam;
  catalog search, cart/wishlist, integer-cent
  coupon/tax/shipping totals, checkout plan,
  order transitions/returns; card/CVV/password
  refused, payment by ref, pending checkout
  restores needsHostCheck); travel-itinerary.js
  (host seam; trips/segments, overlap/layover
  warnings, day grouping at stated UTC offset,
  check-in alerts, integer-cent budget, packing
  checklists, text/ICS/JSON export; passport/
  payment refused, booking refs keepRefs-only,
  live status restores needsHostCheck); nutrition host-fed only, cook
  restores paused); home-automation.js (host
  seam; rooms/devices/capabilities, command and
  scene diff plans, automation rules with
  conditions/cooldowns, energy estimate, history;
  PINs/codes/passwords refused, unlock/disarm/
  camera-privacy confirm-gated and barred from
  rules, device state restores stale); diagnoses/medication refused,
  live session restores paused);
  habit-streak.js (build/quit habits on scheduled
  weekdays, amount check-ins, grace/freeze streak
  maths as of a stated date, quiet-hours reminder
  plan the host delivers);
  study-flashcards.js (decks, TSV import/dedupe,
  bounded ease/interval SRS, daily-capped review
  queue, reveal/grade/undo, retention/forecast,
  focus clock; revealed answer never restores);
  language-learning.js (courses/lessons with
  prerequisites, choice/type/order answers
  normalised, speaking only host-scored, mistakes
  queue, vocab schedule, XP anti-farming/daily
  goal, skill mastery, no proficiency claim);
  music-practice.js (pieces/sections, metronome
  count-in/subdivision/swing/ramp/tap schedule,
  tuner cents from host frequency, attempt log;
  host plays/measures); drawing-animation.js
  (projects/layers/frames/holds/strokes, onion
  skin, loop/ping-pong caller-clock playback,
  render plan; host paints/encodes);
  game-quest-inventory.js (quests with
  prerequisites, collect from current inventory,
  stacks/weight/equipment, rewards once,
  level/XP/currency, host-fed shop);
  simulation-particle.js (seeded deterministic
  emitters/attractors, fixed-step caller clock,
  edge modes, presets, checksum; host paints);
  circuit-electronics.js (DC modified nodal
  analysis, wire node aliases, probes, presets,
  short/floating/overcurrent warnings, netlist
  export; linearised LED, no transient/AC);
  astronomy-planetarium.js (simplified Kepler
  elements, observer RA/Dec/alt/az, elongation/
  phase, rise/set scan, watchlist, tours;
  approximate, not navigation-grade);
  chemistry-periodic.js (118 elements, generated
  electron config, formula parser with hydrates/
  charge, molar mass/composition/empirical,
  exact-rational balancing, stoichiometry,
  dilution/pH, lab inventory);
  geography-quiz-atlas.js (56-place snapshot
  atlas, haversine distance/bearing/nearest,
  collections, routes, seeded capital/country/
  region/nearest quizzes, mastery);
  physics-mechanics.js (point masses, gravity/
  drag/springs, bounds bounce, elastic pairwise
  collisions, energy/momentum measures; no
  rigid-body claim); math-graph-explorer.js
  (safe recursive-descent parser, no eval,
  implicit multiplication, params a-d, sampling
  with discontinuity breaks, numeric derivative/
  Simpson integral/scan+bisection roots/extrema;
  numeric not CAS); history-timeline-atlas.js
  (53-event rounded snapshot, circa flags, lane
  layout, density, contemporaries, tours);
  art-color-studio.js (hex/rgb/hsl parsing,
  HSL/HSV/Lab, WCAG contrast, harmonies,
  palettes, RGB/HSL/Lab gradients, approximate
  colour-vision simulation);
  biology-cell-explorer.js (cells/organelles,
  DNA/translation/ORF/Punnett, growth/enzyme/
  osmosis); geology-earth-explorer.js (layers,
  rocks/Mohs/cycle, plates, quake/time/dating);
  weather-simulation-lab.js (atmosphere/fronts,
  seeded grid simulation, trend model, not a forecast);
  robotics-arm-simulator.js (planar FK, analytic +
  CCD IK, Jacobian, gravity torque, waypoint
  programs, obstacle checks; not robot control); not for flight);
  marine-navigation.js (snapshot ports, set/drift,
  dead reckoning, bearing fix, tide/clearance;
  not for navigation); not grid
  operations); not
  navigation); not code advice); not agronomy); not welfare advice);
  interior-room-designer.js (furniture catalogue,
  paint/flooring quantities, layout walkway BFS,
  palettes/lighting/budget; sketch only); not camera
  control); make a toile); not a load rating); no G-code);
  not EDA/DRC); no G-code/control); no food-safety claim); no health
  claim); no blood-alcohol estimate);
  not veterinary advice, no dosing); no guest
  contacts); no
  addresses); no contacts
  or legal advice); no attendee data); no
  contacts, no auto-apply); no exam answers);
  not financial advice); no customer data); sketch only, no
  permit/code advice, no address); reminders only, no
  diagnosis/repair, no VIN/plate); no
  location/route, no live weather advice); planning only, no medical/
  official advice, no contacts); not
  medical/feeding advice, no child data); not
  medical advice, no personal data); safeguarding refused, no
  volunteer data); legal/tax refused, no donor
  data); safeguarding/assessment
  refused, no pupil data);
  copyright/legal refused, no member data); medical/
  selection refused, no player data);
  licensing/safety refused, no performer
  data); licensing/safety refused,
  no performer data); contract/safety refused, no fan
  data); copyright/legal refused, no guest
  data);
  licensing/legal refused, no player data);
  never builds, signs or publishes, no signing
  key stored); never connects or
  executes, no connection string or row data); no scanning, credential testing or
  secret storage, not a compliance claim); no
  conformance certification, no user data); never pages or notifies,
  no incident contents stored);
  never backs up or restores, no key stored); never profiles or tunes,
  no profile contents stored);
  never writes or publishes, no document
  contents stored);
  never publishes or commits a date, no
  customer data stored); never
  recruits or identifies anyone, no personal
  data stored);
  never sends, publishes or buys ads, no
  audience data stored); never
  contacts anyone, no customer data stored);
  never sends a reply or closes a ticket, no
  customer data stored); never contacts,
  identifies or rejects anyone, counts only); never orders or
  ships, no supplier data stored); distinct from inventory-warehouse and
  small-business, never orders, signs or pays,
  no vendor data stored);
  never sets or publishes a price, no customer
  data stored); distinct from user-research, never
  launches, stops or ships, no personal data);
  distinct from documentation and marketing-
  campaign, never publishes or sends, no draft
  contents stored); distinct
  from sales-pipeline and finance/budget, never
  cancels, charges, refunds or contacts, counts
  only, no customer data stored); distinct
  from moving/relocation and travel itinerary,
  never books, ships or tracks live, no exact
  addresses or tracking data stored);
  distinct from hiring-pipeline pre-offer and
  classroom, never hires, fires or contacts,
  counts only, no employee data stored); distinct from architecture
  floor sketch and home renovation, never books,
  contracts or certifies, no access codes or
  security layouts stored); arithmetic only,
  no advice claim, never buys, cancels or files
  a claim, no policy numbers, health or payment
  data stored); caller numbers only, no valuation
  claim, never buys, sells or lists, no exact
  addresses or owner/tenant data stored); explicitly not tax
  advice, never files or pays, no tax ids,
  document contents or bank details stored); distinct from
  finance/budget and retirement-savings,
  arithmetic only, never borrows, pays or
  applies, no account or creditor data stored);
  distinct from shopping cart and inventory-
  warehouse, never sells, orders or pays, no
  customer names, payment data or security
  details stored); distinct from home
  renovation and architecture floor, no
  engineering claim, never contracts or
  permits, no site-address, client or
  security data stored); distinct from
  vehicle maintenance and logistics delivery,
  no safety claim, never dispatches or
  drives, no location, driver, plate or VIN
  data stored);
  distinct from health/activity and senior/
  baby care, counts only, explicitly not
  medical advice, never diagnoses, treats,
  prescribes or books, no patient, health
  or insurance data stored); counts only, not legal advice, never
  files or signs, no client-name, case-
  content, privileged or account data stored); distinct from
  system-monitor and package-manager
  models, counts only, never repairs or
  charges, no customer-name, device-
  content, password/credential, payment
  or exact-address data stored); distinct from voice-
  recorder model, counts only, never
  transcribes or charges, no customer-
  name, audio/transcript-content, contact
  or payment data stored); distinct from interior room
  designer, counts only, never designs
  or charges, no client-name, exact-
  address, contact or payment data
  stored)

 0.99.100 packs to
  10000 = 1.0.0 and was not released.
- Contracts: docs/rustos-shell-models.md. Tests: shell
  models 516/516 (shell), core suite 843/843
  (core, counted separately), rustos_shell
  selftest 46/46, drag_window 29/29. Known limitations: models are not
  yet integrated with a host (pointer, keys, painting, persistence);
  target-device validation remains pending.

Planned work: run the Round 18 validation procedures on target hardware
(HD 4600 first); implement lossy WebP (VP8 intra decoder — boolean
arithmetic coder, DCT, prediction modes; still-image VP8 first, followed
by ALPH and lossy ANMF frames, with a specified error until then) and
operating-system accessibility bridge host integration (AT-SPI/UIA/AX
host process draining the Round 32 interface, with object lifetimes and
threading handled host-side). Both items are specified but not yet
implemented. Subsequent glyph coverage for CJK, Arabic, and Hebrew is
subject to maintainer prioritisation.
