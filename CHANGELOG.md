# Changelog

tok-ui uses semantic versioning, bumped by stage (Tok family
convention): patch for fixes, minor for a feature stage,
major for breaking changes. `VERSION` is the single source
of truth; CLI `--version`, `tu_version()` /
`tokui_version()`, the Rust crate and pkg-config are checked
against it in tests. The Tok family is at 0.3.0
(2026-12-21; patch = small bugfixes, minor = bigger
features); tok-ui moved ahead to 0.4.0 for Round 1,
0.5.0 for Round 2, 0.6.0 for Round 3, 0.7.0 for
drag-and-drop, 0.8.0 for Round 4, 0.9.0 for Round 5,
0.10.0 for Round 6, 0.11.0 for Round 7, 0.12.0 for
Round 8, 0.13.0 for Round 9, 0.14.0 for Round 10,
0.15.0 for Round 11, 0.16.0 for Round 12 and
0.17.0 for Round 13, 0.18.0 for Round 14,
0.19.0 for Round 15, 0.20.0 for Round 16,
0.21.0 for Round 17, 0.22.0 for Round 18,
0.23.0 for Round 19, 0.24.0 for Round 20,
0.25.0 for Round 21, 0.26.0 for Round 22,
0.27.0 for Round 23, 0.28.0 for Round 24 and
0.29.0 for Round 25, 0.30.0 for Round 26,
0.31.0 for Round 27, 0.32.0 for Round 28,
0.33.0 for Round 29, 0.34.0 for Round 30,
0.35.0 for Round 31, 0.36.0 for Round 32,
0.37.0 for Round 33, 0.38.0 for Round 34,
0.39.0 for Round 35 and 0.40.0 for Round 36
(bigger-feature rounds,
like tok-tools on 0.4.0).

## 0.40.1 — Draggable 3D GPU demo (2026-12-22)

- Native `crates/tokui-wgpu/examples/drag_window.rs`: draggable
  Bright & Cool tok-ui window, lit 3D torus/cube/particles via
  wgpu, orbit/zoom, SHAPE/SPIN/STRESS, FPS + adapter name shown,
  loud software/no-adapter labelling. Selftest 29/29.
- `examples/drag-window.html` WebGL iPad preview (labelled, not
  tok-ui wgpu) + node test 18/18. On-box HD 4600 proof owed.

## 0.40.0 — Round 36: OpenType seam (2026-12-22)

- **Shaping plan, not GSUB/GPOS parsing**:
  `tu_ot_features()` (tag/default/paint list),
  `tu_ot_feature_supported(tag)`,
  `tu_text_kern(a, b)` (thousandths of a cell) and
  `tu_text_ot(s, features)` JSON plan — per cluster
  feature (liga/dlig/kern/frac/smcp/case/tnum/onum/
  zero/none), substitute codepoint, advance cells
  (consumed ligature/fraction clusters advance 0),
  `kern_after`, glyph native/placeholder. Feature
  string comma/space separated, `-tag`/`tag=0`
  disables; liga+kern default on. Tok/C/Rust
  (`ot_features`/`ot_feature_supported`/`text_kern`/
  `text_ot`). Ligature glyphs U+FB00..FB04
  (ff/fi/fl/ffi/ffl) paint natively; frac 1/4-1/2-3/4
  and smcp substitutes are native glyphs.
  Example `examples/round36.tui`.
- Tests: suite 830 -> 839, Tok lib 188 -> 193,
  C 86 -> 88. Partials: kern is plan-only (native
  paint stays monospace), dlig/case/onum substitutes
  host-supplied (subst 0), no font file read, no
  Arabic/Indic shaping (placeholder + missing).

## 0.39.0 — Round 35: Greek + Cyrillic glyphs (2026-12-22)

- **Tok Mono paints Greek + Cyrillic**: Greek
  capitals/lowercase/final sigma + tonos/diaeresis
  (incl. ΐ/ΰ double mark), Cyrillic А-я + Ё +
  Ukrainian ЄІЇҐ. True Latin lookalikes reuse the
  ASCII bitmap (Alpha=A, Ve=B, En=H — same shape,
  honest cross-script collision), the rest are
  procedural strokes in canonical 10x20 coords;
  Cyrillic lowercase is the small-cap form except
  а/е/о/р/с/у/х. Combining marks compose onto
  Greek/Cyrillic bases (key 0x120000+base*16+mark),
  so α + U+0301 paints ά. `tu_glyph_supported` /
  `tu_text_missing` / `tu_text_shape` report the
  new coverage unchanged in shape. Example
  `examples/round35.tui`.
- Tests: suite 820 -> 830, Tok lib 186 -> 188,
  C 85 -> 86; Greek/Cyrillic/tonos atlas bitmaps
  pairwise distinct within each set, none
  placeholder, both examples compile. Partials:
  no CJK/Arabic/Hebrew/Armenian/Georgian or Greek
  Extended polytonic glyphs yet.

## 0.38.0 — Round 34: animated WebP, lossless frames (2026-12-22)

- **ANIM/ANMF decode in pure Tok**: VP8X canvas,
  background colour, loop count (plays; reported
  APNG-style plays-1, 0 = forever), frame rects
  (x/y stored halved), durations (0 clamps to
  100ms), blend (alpha-over vs overwrite) and
  dispose-to-background flags. The frame covering
  the host clock composites (CLI `--time`, the
  GIF/APNG seam); retained source live-advances on
  `tu_set_time` (Round 28 seam, no recompile).
  VP8L core factored out (`wp_decode_l`) and shared
  with the still path; ICCP/EXIF apply to the
  composited canvas. Format 7 = `webp-anim`
  (`tu_image_format(_name)` Tok/C/Rust, draw JSON).
  Example `examples/round34.tui` (4x250ms,
  `make_round34_image.py` pure-stdlib encoder;
  PIL/libwebp reads it back, 4 frames).
- Tests: suite 808 -> 820, Tok lib 183 -> 186,
  C 83 -> 85; libwebp animated fixture decodes,
  constructed blend/dispose/loop/finished-hold
  pixel-exact. Partial: lossy VP8 frames (and
  ALPH) are the honest line-numbered error when
  the clock needs them; frame cap 256.

## 0.37.0 — Round 33: non-ASCII glyphs + shaping seam (2026-12-22)

- **Tok Mono past ASCII**: Latin-1 letters/symbols,
  Latin Extended-A, and common punctuation/symbols/
  arrows (EUR/GBP/YEN, (c)/(r)/TM, fractions,
  guillemets, dashes, quotes, arrows, check/cross,
  star/heart/suits, math signs) paint natively --
  base bitmap + diacritic composed at atlas time
  into the cell headroom, symbols procedural in
  canonical 10x20 coords, both scales. Combining
  marks (U+0300..U+0328 set: grave/acute/circumflex/
  tilde/diaeresis/ring/cedilla/macron/breve/caron/
  double-acute/ogonek/dot/slash) compose onto their
  cluster base: e + U+0301 paints the precomposed
  e-acute glyph, byte-identical in the atlas.
- **Shaping seam queries** Tok/C/Rust:
  `tu_glyph_supported(cp)`, `tu_text_missing(s)`
  (clusters needing a host font), `tu_text_shape(s)`
  JSON cluster list (off/len/cp/cells/dir/glyph
  native|placeholder/joining isolated|initial|
  medial|final for Arabic-script/ligature flag for
  fi/fl/ff starts). Example `examples/round33.tui`.
- Tests: suite 796 -> 808, Tok lib 179 -> 183,
  C 81 -> 83; Latin-1 + Ext-A atlas bitmaps
  pairwise distinct (<=2 collisions allowed, none
  placeholder) at label scale, heading scale too.
  Partials: no OpenType GSUB/GPOS and no Greek/
  Cyrillic/CJK/Arabic/Hebrew glyphs natively yet --
  those clusters paint the placeholder and report
  `missing`; hosts/browser shape them for real.

## 0.36.0 — Round 32: OS a11y bridge seam (2026-12-22)

- **Bridge JSON out**: `tu_a11y_bridge_json(platform)`
  for atspi/uia/ax/generic — Round 24 tree with stable
  ids, platform role names (mapping table +
  `tu_a11y_platform_role` query), states/values,
  supported actions per node, and queued live events
  translated to platform event names. CLI
  `--a11y-bridge OUT [--a11y-platform NAME]`.
- **Actions in**: `tu_a11y_action` (press/toggle/
  select/expand/collapse/increment/decrement/focus)
  and `tu_a11y_set_value` (textbox/slider/select)
  mutate the real tree, repaint, and queue new
  activate/state/focus events. Tok/C/Rust. Example
  `examples/round32.tui` (+ html/png/bridge json).
- Tests: suite 780 -> 796, Tok lib 170 -> 179,
  C 77 -> 81. Partial: no AT-SPI/UIA/AX OS calls
  in-tree; the host bridge owns them.

## 0.35.0 — Round 31: WebP lossless VP8L (2026-12-22)

- **Pure-Tok VP8L decoder**: all four transforms
  (predictor/cross-colour/subtract-green/colour-
  indexing), meta prefix codes (cap 128 groups),
  colour cache, LZ77 + plane distances; VP8X
  containers with ICCP matrix profiles applied
  (kind 4, else kind 3) and EXIF orientation.
  Draw JSON `"format"` + `tu_image_format(_name)`
  Tok/C/Rust (5 = WebP). Lossy VP8 / animated WebP
  are honest line-numbered errors. Example
  `examples/round31.tui` (pure-stdlib literal VP8L
  encoder for the art).
- Tests: suite 764 -> 780, Tok lib 169 -> 170,
  C 76 -> 77; libwebp fixtures pixel-exact
  (predictor/cross-colour/subtract-green/palette/
  cache/LZ77/VP8X-ICC/EXIF). Partials: side cap
  1024, meta groups cap 128.

## 0.34.0 — Round 30: drag-drop / a11y live events (2026-12-22)

- **Live event queue** (ring of 64, monotonic seq):
  drag-start / drag-over (target change only) / drop /
  drag-cancel / reorder from the host drag session,
  focus from `tu_focus_set`, announce from
  `tu_announce(id, text)`. `tu_event_count/kind/seq/
  source/target/text/assertive/clear` Tok/C/Rust
  (`events()` -> `Vec<LiveEvent>`); drain + clear,
  seq tells new from seen across compiles (queue
  clears on compile). `live=polite|assertive|off`
  prop: HTML `aria-live`, a11y JSON `live` field,
  assertive honoured by announce. HTML drag script
  dispatches `tokui-drag-start/over/cancel` (+ the
  existing `tokui-drop`) and speaks drag state into
  an injected aria-live region. Example
  `examples/round30.tui` (+ html/png/a11y json).
- Tests: suite 753 -> 764, Tok lib 164 -> 169,
  C 74 -> 76. Partials: announce text is the latest
  only (older announce events keep kind/source/
  assertive, text reads current), no OS screen-reader
  bridge in-tree (host drains the queue).

## 0.33.0 — Round 29: text shaping / bidi seam (2026-12-22)

- **UTF-8 cell measure**: combining marks, variation
  selectors and ZWJ chains 0 cells, East-Asian wide +
  emoji 2, everything else 1 (the U+25CF identity dot
  is 1 cell now, was 3 bytes). Wrap/ellipsis break on
  cluster boundaries, never inside a sequence; invalid
  bytes are 1 cell each. **Bidi seam**: base direction
  from `dir=ltr|rtl|auto` or first strong character
  (Hebrew/Arabic = RTL), RTL lines right-align by
  default, glyphs paint in visual run order (UAX#9
  seam: neutrals/digits attach, RTL runs reversed,
  run order reversed under RTL base). Scene text ops
  carry `dir:"rtl"`, HTML emits `dir=` + `[dir=rtl]`
  CSS, a11y JSON carries `dir`. Queries
  `tu_text_cells/dir/visual` Tok/C/Rust
  (`text_cells/text_is_rtl/text_visual`). Example
  `examples/round29.tui` (+ html/png).
- Tests: suite 740 -> 753, Tok lib 160 -> 164,
  C 72 -> 74. Partials: no OpenType shaping (Arabic
  joining/ligatures) and no non-ASCII glyphs in Tok
  Mono yet — clusters paint one placeholder glyph
  natively; HTML/browser shapes for real. Caret/
  selection indices stay byte indices into value=.

## 0.32.0 — Round 28: animation live advance (2026-12-22)

- **Compile once, `tu_set_time` walks the frames.**
  Animated GIF/APNG images retain their source bytes
  in a static 8 MiB pool at compile; when the clock
  leaves the interval the pooled frame covers,
  `tu_set_time` re-decodes that image in place
  (forwards, backwards, across loop wraps; finished
  finite loops hold the last frame). Draw ops,
  layout and image indices never move; a failed
  re-decode or missing pool headroom keeps the old
  frame. `tu_image_frame` Tok/C/Rust
  (`image_frame`) reports the pooled frame index.
  Example `examples/round28.tui` (+ html/png at
  `--time 500`).
- Tests: suite 729 -> 740, Tok lib
  155 -> 160, C 68 -> 72. Partials: sources over the
  retained-pool budget hold the compiled frame
  (advance by recompile, the old seam); `.tdl`
  images are not retained.

## 0.31.0 — Round 27: ICC profile application (2026-12-22)

- **Matrix RGB ICC profiles convert to sRGB at
  decode, colour kind 4.** PNG `iCCP` inflated in
  Tok (soft failure, never a compile error), JPEG
  APP2 `ICC_PROFILE` segments reassembled in
  sequence order. rXYZ/gXYZ/bXYZ columns through
  Bradford D50->D65, rTRC/gTRC/bTRC `curv`
  (identity/gamma/table) and `para` (types 0-4),
  integer fixed point; header rendering intent
  reported. LUT-only, CMYK, grey and malformed
  profiles keep kind 3 with the Round 26 gAMA/cHRM
  fallback (PNG) or as-stored pixels (JPEG).
  Example `examples/round27.tui` (+ html/png;
  `make_round27_image.py` sRGB/P3-ICC/linear-ICC
  panels match, max diff 3/255).
- Tests: suite 715 -> 729, Tok lib 154 -> 155, C 67 -> 68.
  Partials: no per-intent LUT rendering (matrix
  path is relative-colorimetric), 1 MiB profile
  cap, grey images do not take RGB profiles.

## 0.30.0 — Round 26: colour-management seam (2026-12-22)

- **Pool pixels are sRGB; painters unchanged.** PNG
  precedence: iCCP (kind 3, reported not applied,
  gAMA/cHRM fallback conversion when present) > sRGB
  chunk (kind 1, identity, intent reported) >
  gAMA/cHRM (kind 2, converted at decode) > assumed
  sRGB (kind 0; GIF/PPM/PAM, JPEG without APP2 ICC;
  JPEG ICC_PROFILE is kind 3). Integer fixed-point
  conversion: decode LUT (gAMA 0.45..0.46 = sRGB TRC,
  else pure power), cHRM primaries matrix Q12 (grey
  neutral), sRGB encode LUT, Q16 log2/exp2.
  `tu_image_colour/gamma/intent` Tok/C/Rust
  (`image_colour`); draw JSON images carry
  colour/gamma/intent. Malformed/late colour chunks
  ignored, first valid wins. Example
  `examples/round26.tui` (+ html/png;
  `make_round26_image.py` sRGB/linear/P3 panels).
- Tests: suite 702 -> 715, Tok lib 153 -> 154,
  C 66 -> 67. Partials: ICC not applied, no Bradford
  adaptation, 16-bit high byte before conversion.

## 0.29.0 — Round 25: APNG animation (2026-12-22)

- **APNG decode in pure Tok** (acTL/fcTL/fdAT over the
  Round 5 PNG decoder): sequence validation, frame
  rects, all colour types/depths/interlace per frame,
  split data chunks. fcTL before IDAT = IDAT is
  frame 0; otherwise the default image is a poster,
  not part of the animation. Blend SOURCE/OVER,
  dispose leave/clear-rect/restore-previous, eXIf
  orientation once on the composited canvas. The
  frame covering the host clock at compile time
  composites (CLI `--time`, the Round 23 GIF seam);
  delay num/den (den 0 = 100, 0ms clamps to 100ms),
  num_plays 0 forever / n plays then hold last,
  reported via `tu_image_frames/duration/loop` in
  GIF loop terms. Draw-list JSON images carry
  frames/duration/loop (additive; .tdl unchanged).
  Example `examples/round25.tui` (+ html/png;
  `make_round25_image.py` 4 frames x 250ms).
- Tests: suite 679 -> 702, Tok lib 152 -> 153,
  C 65 -> 66. Partials: advance by recompile at a
  new clock time, later frames chunk-validated not
  decoded, no colour management (unchanged).

## 0.28.0 — Round 24: accessibility tree export (2026-12-22)

- **Native a11y tree JSON** (`tok-ui-a11y` v1):
  `tu_a11y_json()` Tok / `tokui_a11y_json()` C /
  `Tokui::a11y_json` Rust / CLI `--a11y OUT.json`.
  Role/name/id/bounds/states/children per visible
  node (role=/aria= honoured, checked/selected/
  expanded/disabled, values, table row/col/spans,
  heading level 2); decorative and hidden-at-width/
  closed-tree/unopened-menu nodes pruned; root null
  after parse_tdl/composite. Example
  `examples/round24.tui` (+ html/png/a11y json).
- Tests: core 673 -> 679, Tok lib 152, C 65 (Round
  23+24 checks together: 149 -> 152, 62 -> 65).
  Partials: static snapshot per compile, no live
  regions/focus events, layout groups retained.
- Packed version corrected to the documented formula
  (2800 = 0.28.0; it had drifted to 2400).

## 0.27.0 — Round 23: GIF decode + animation clock (2026-12-22)

- **GIF87a/89a decode in pure Tok**: LZW (12-bit
  dictionary growth, clear codes), global/local
  palettes, interlace, transparency, disposal 0-3,
  NETSCAPE2.0 loop. The frame covering the host
  clock at compile time composites onto the logical
  screen (CLI `--time` sets it before compiling);
  delay 0/1cs clamps to 100ms, infinite loops wrap,
  finite loops hold the last frame.
  `tu_image_frames/duration/loop` Tok/C/Rust report
  totals (stills 1/0/-1). Example
  `examples/round23.tui` (+ html/png;
  `make_round23_image.py` 4 frames x 250ms).
- Tests: core -> 673 (noise full-buffer vs the
  Python encoder, interlace+local palette,
  transparency, disposal 2/3, time/loop selection,
  corrupt errors, example); cross-checked against
  PIL-encoded GIFs in the sandbox (noise + animated
  loop) — not a test dependency. Partials: advance
  by recompile at a new clock time (tu_set_time
  alone does not re-decode), disposal 2 clears to
  transparent, no colour management (unchanged).

## 0.26.0 — Round 22: area-average downscale (2026-12-22)

- **Bilinear downscale area-averages** (CPU reference
  painter): each dst pixel integrates its exact src
  footprint with fractional edge weights, separable
  with an upscale axis's bilinear taps, premultiplied
  (transparent RGB cannot bleed), clamped to the src
  crop. Nearest, 1:1 and pure upscale byte-identical.
  **wgpu painter**: bilinear textures carry a
  CPU-generated premultiplied mip chain (`mip_chain`/
  `mip_levels`/`mip_chain_bytes`; cache bytes include
  mips), linear sampler + shader derivatives pick the
  level; nearest binds a base-level-only view (lod
  clamp 0), glyph atlas single-level. No adapter is
  still a loud typed error — host falls back to CPU,
  never silent software. Example
  `examples/round22.tui` (+ html/png;
  `make_round22_image.py` 192x192 fine detail shown
  96x96 both filters).
- Tests: core 644 -> 651 (checker average vs nearest
  alias, 1:1 identity, fractional 48->32 footprint,
  anamorphic, premultiplied alpha, round22 example),
  tokui-wgpu 13 -> 14 (mip chain/levels/bytes/odd
  dims/premultiplied headless; sandbox adapter tests
  assert the loud no-adapter fallback). Partials: GPU
  mip approximates the CPU exact average (odd-dim
  fold, crop-edge bleed possible); HD 4600 proof owed.

## 0.25.0 — Round 21: PNG eXIf orientation (2026-12-22)

- **PNG `eXIf` orientation honoured at decode** (pure
  Tok): bare TIFF payload before IDAT through the new
  shared `exif_orient` parser (JPEG APP1 refactored
  onto it, behaviour unchanged) — IFD0 tag 0x0112,
  1..8, II/MM, bounds-checked. Displayed-order pool
  write, displayed size swapped for 5..8, alpha and
  Adam7 scatter compose. Malformed/out-of-range,
  late (after IDAT) or second eXIf ignored with
  pixels as stored, never an error; first valid wins.
  Example `examples/round21.tui` (+ html/png;
  `make_round21_image.py`: stored 96x64, eXIf 6,
  displayed 64x96).
- Tests: core 629 -> 644 (all 8 orientations
  full-buffer vs Python transform, big-endian,
  bad-magic/9/truncated/late ignored, first-wins,
  round21 example). Partials: IFD0 only, no colour
  management (unchanged).

## 0.24.0 — Round 20: EXIF orientation (2026-12-22)

- **EXIF orientation honoured at JPEG decode** (pure
  Tok): APP1 `Exif\0\0` TIFF IFD0 tag 0x0112, values
  1..8, both byte orders (II/MM), every offset bounds-
  checked against the segment. Pixels land in the image
  pool already rotated/flipped and `img_w`/`img_h` are
  the displayed size (swapped for 5..8), so fit/scale,
  draw list, HTML embed and wgpu upload need no
  orientation logic — phone photos land upright like in
  a browser. Malformed, out-of-range or non-Exif APP1
  (XMP) is ignored with pixels as stored, never an
  error; first valid Exif APP1 wins. Baseline and
  progressive both (orientation applies at pool
  write-out). Example `examples/round20.tui` (+ html/
  png; `make_round20_image.py` inserts EXIF 6 into the
  Round 11 art: stored 96x64, displayed 64x96).
- Tests: core 614 -> 629 (all 8 orientations full-
  buffer vs the Python transform of the as-stored
  decode, big-endian TIFF, bad-magic/9/0/XMP ignored,
  first-wins, round20 example). Partials: IFD0 only
  (no EXIF sub-IFD/thumbnail), no colour management
  (unchanged), PNG eXIf not read.

## 0.23.0 — Round 19: rowspan=0 (2026-12-22)

- **Table `rowspan=0`, the HTML span-to-end form**:
  a cell covers every remaining row of its contiguous
  head/body section — a head span stops at the body, a
  body span runs to the last row, and adding a row
  grows the span. Authored value is kept (`n_rspan`,
  HTML emits `rowspan="0"`); `table_place` resolves the
  effective span (`n_erspan`) that placement, heights
  (incl. `h=` deficit distribution), paint deferral,
  hit test and sort all read, so rowspan=0 can never
  overflow or cross sections. `rowspan=-1`/13+ and
  non-cell rowspan=0 are line-numbered errors (range
  message now `0..12`). Table sort pins a rowspan=0
  body group last — it spans to the end by definition,
  sorting it up would cover rows it never covered;
  groups before it sort normally. Example
  `examples/round19.tui` (+ html/png).
- Tests: core 605 -> 614, Tok lib 147 -> 149 (body/
  head section ends, colspan+rowspan=0 block, last-row
  rowspan=0 as plain cell, error cases, hit height,
  sort pinning, round19 example). Partials: sections
  are contiguous head/body runs (interleaved head rows
  form separate sections, as authored); sort key of a
  pinned group is moot by construction.

## 0.22.0 — Round 18: real-host proof prep (2026-12-22)

- **Proof prep for every owed real-host proof**
  (`hosts/proof/`): one script + checklist per host —
  `proof-linux-hd4600.sh` (wgpu paint on Joel's box,
  adapter must name the HD 4600; NO ADAPTER/llvmpipe/
  SwiftShader is a failed proof, never a pass),
  `proof-macos.sh`, `proof-windows.ps1`/`.cmd`,
  `proof-android.sh` (real NDK compile; device demo
  honestly blocked on the missing aarch64 libtokui
  object), `proof-ios.sh` (real SDK compile, device +
  simulator; signed device blocked on signing team +
  arm64 libtokui). Prerequisites checked first,
  compile-only proof labelled and opt-in
  (`TOKUI_PROOF_COMPILE_ONLY=1`), every script ends
  `COMPLETED SUCCESS!!!` / `COMPLETELY FAILED!!!`.
  `hosts/proof/README.md` matrix + `CHECKLISTS.md`
  evidence boxes; iOS `Info.plist` version swept
  0.12.0 -> 0.22.0. Example `examples/round18.tui`
  (+ html/png); dist/install now ship `hosts/proof/`
  and `docs/chrome-seam.md`.
- Tests: core 602 -> 605 (round17/18 examples +
  proof-prep suite), proof-prep static 36/36
  (`hosts/tests/test_proof_prep.py`, claims no host).
  Sandbox HD 4600 script run fails honestly with the
  loud no-adapter fallback — expected, not a pass.
  Partials: no real host was available in the
  sandbox; every device/box proof remains owed.

## 0.21.0 — Round 17: chrome prototype seam (2026-12-22)

- **Browser chrome prototype seam, tok-ui demo only**
  (`runtime/demo/chrome.{tui,js}`, contract
  `docs/chrome-seam.md`): NOT Pluto implementation —
  the real Pluto bookmark dock stays mockup-only
  until Erin says otherwise, and no Pluto code is
  touched. Host owns tabs/history/bookmarks/page/
  loading; chrome is a pure view emitting intents
  (`onTab`/`onCloseTab`/`onNewTab`/`onNavigate`/
  `onBookmark`/`onAddBookmark`/`onRemoveBookmark`/
  `onNav`/`onStar`), host answers via `setProps`.
  Horizontal tabs with close/new, address draft
  editing (click, type, Backspace, Enter/Go,
  Escape cancels), back/forward disabled from props,
  vertical icon-only bookmark dock (initial badge,
  tooltip title+desc, hide/show auto-hide sim,
  edit/save star with remove + add), loading label +
  progress, page slot. Host simulation
  `runtime/demo/chrome-demo.{js,tui}`; example
  `examples/round17.tui` (+ html/png).
- Tests: runtime imports 39 -> 48 (shipped demo
  intents end-to-end, address draft/Escape, loading +
  page slot props). Partials: 12 tab/bookmark
  dispatch cap stated, no favicon fetch, delayed
  dock tooltips ellipsize natively when shown (HTML
  carries full text), loading overlay/address
  gradient are host-composited paint, not chrome.

## 0.20.0 — Round 16: progressive JPEG (2026-12-22)

- **Progressive JPEG decode, pure Tok** (SOF2, beside
  baseline SOF0/SOF1): spectral-selection and
  successive-approximation scans — DC first/refine,
  AC first (run/size of Al-shifted coefficients, EOBRUN,
  ZRL), AC refinement (new coefficients at 1<<Al,
  correction bits, EOBRUN correction-only blocks),
  restart markers reset prediction+EOBRUN per scan,
  DHT/DQT redefinition between scans, DC scans need
  only the DC table / AC only the AC table. Coefficients
  accumulate in i32 planes (MCU-padded block grid, cap
  4,194,304 entries); dequantize + integer IDCT once at
  EOI into the baseline planes/pool (fit, scale, draw
  list, HTML, wgpu unchanged). Grey, 4:4:4/4:2:2/
  4:2:0/4:1:1, Adobe CMYK/YCCK; nearest chroma as
  baseline. A component with no DC scan at EOI is a
  truncated-frame error. Example `examples/round16.tui`
  (+ html/png; libjpeg art embedded by
  `make_round16_image.py`).
- Tests: core 595 -> 602 (libjpeg progressive fixtures
  444/420/grey/restart/CMYK + the old progressive-error
  fixture now decoding, truncated-progressive error,
  round16 example). Partials: arithmetic/lossless/
  12-bit/hierarchical still errors; EOI required.

## 0.19.0 — Round 15: scoped slots (2026-12-22)

- **Scoped slots** (runtime prelude): child passes data
  into parent slot content per occurrence —
  `ui.slot("row", fallback, {item, index})` /
  `ui.slot("row", scope)` / `ui.slot(scope)` /
  `ui.slot(null, fallback, scope)`; parent source
  (children/slots props or children block) reads
  `{{item}}`/`{{index}}`/`{{owner.name}}` placeholders
  (scalar substitution like `{{prop}}`, escaped in
  strings, raw outside, unknown visible, dotted lookup
  also for props). Substituted before parent expansion/
  namespacing, so scoped ids (`id=pick-{{index}}`) stay
  the parent's. One occurrence per `ui.slot` call in
  the child's template render, each with its own scope
  + fallback — lists splice per row. Demo
  `runtime/demo/scoped-demo.js` + `rows.{tui,js}`;
  example `examples/round15.tui` (+ html/png).
- Tests: runtime imports 33 -> 39 (shipped demo click,
  JS-embed items/escaping/dotted, scoped fallback,
  default-slot two scopes). Partials: static
  `{{slot:name}}` unscoped, scalar scope values only.

## 0.18.0 — Round 14: declarative children blocks (2026-12-22)

- **Children-block syntax for declarative embed**
  (runtime prelude): `embed "card.tui" key=card {
  slot header { label "H" id=head } label "default"
  slot footer { button "ok" id=ok } }` — top-level
  block content is the default slot, top-level
  `slot name { ... }` blocks are named slots (bare
  `slot { ... }` feeds the default). Identical
  semantics to `ui.embed` children/slots props: slot
  ids stay the parent's and route there, keyed state
  survives re-renders, content re-renders with the
  parent template. Block wins over same-named props;
  empty block leaves the child fallback; repeated slot
  name replaces. Nested embeds with their own blocks
  work inside slot content; braces in strings/comments
  don't end the block; unclosed block renders a
  visible error panel (siblings keep running).
  Demo `runtime/demo/children-demo.js` + `card.tui`;
  example `examples/round14.tui` (+ html/png).
- Tests: runtime imports 26 -> 33 (named/default slots,
  parent-id routing, braces in strings/comments, nested
  embed in slot, shipped demo, unclosed-block panel).
  Core suite 595/595 after Rounds 13+14. Partials: slot
  blocks top-level only, no scoped-slot props.

## 0.17.0 — Round 13: CPU region repaint (2026-12-22)

- **CPU dirty-rect repaint, matching wgpu `paint_dirty`**:
  `tu_dirty_reset/add/count` stage up to 64 rects
  (cleared on compile/parse_tdl, bad sizes rejected),
  `tu_paint_dirty()` clears each rect to transparent in
  the retained framebuffer and replays only intersecting
  paint ops scissored to clip-stack ∩ dirty; ops outside
  never dispatch, pixels outside untouched byte-for-byte.
  `tu_paint_region(x,y,w,h)` one-rect form; fully-outside
  rects no-op. Exact-cover coalescing (contained drop,
  edge-sharing merge — cleared area never grows);
  still-overlapping rects return -1, nothing painted;
  empty staging 0; success returns op dispatches. The
  same `diff_dirty` rects now feed CPU or GPU hosts.
  C ABI `tokui_dirty_*`/`tokui_paint_dirty`/
  `tokui_paint_region`; Rust `Tokui::paint_dirty`/
  `paint_region` with `Error::DirtyRects`.
  Example `examples/round13.tui` (+ html/png).
- Tests: lib Tok +13 checks, C ABI +6, Rust crate
  region-repaint asserts (region == full paint, outside
  == old frame, overlap error paints nothing, rich-scene
  idempotence). Partials: host still retains the frame
  and supplies rects (auto-diff is wgpu-side), glyph/
  image ops dispatch whole when intersecting (scissored
  per pixel, not sub-rect cropped).

## 0.16.0 — Round 12: draw-list auto-diff dirty tracking (2026-12-22)

- **`diff_dirty(old, new) -> FrameDiff`** (tokui-wgpu):
  hosts stop hand-tracking frame changes; the disjoint
  dirty rects feed `paint_dirty` directly. Common
  prefix/suffix trim + indexwise middle compare,
  effective bounds include clip-stack context (mirror
  of `lower`), atlas changes dirty every glyph, image
  changes dirty that image's blits, viewport change is
  a full repaint, identical frames diff empty.
  Overlapping bounds merge to bounding boxes; >64 rects
  or >60% viewport area collapses to one full rect.
  `op_bounds(op)` exposed; `FrameDiff` carries rects,
  full flag, changed-op count, dirty area.
  Conservative-sound, never exact-minimal: insertions
  dirty the shifted tail's bounds. Example
  `examples/round12.tui` (+ html/png).
- Tests: tokui-wgpu 11 -> 13 (auto-diff + texture
  identity, headless; GPU tests still assert the loud
  no-adapter fallback in the sandbox — no fake GPU
  claim, HD 4600 proof still owed). Partials: no LCS
  alignment, host still owns frame retention, CPU
  painter has no region-repaint entry point yet.

## 0.15.0 — Round 11: JPEG decode, pure Tok (2026-12-22)

- **JPEG baseline decode, pure Tok, no external deps**:
  marker walk (APPn/COM skipped, Adobe APP14 transform
  honoured), DQT (8/16-bit), DHT canonical Huffman,
  DRI/RSTn restart markers, FF00 stuffing, DC prediction
  + AC run/size, dequantize + separable fixed-point
  integer IDCT (cos table scaled 8192, no floats).
  SOF0 + SOF1, 8-bit, sampling 1..4 per axis (4:4:4,
  4:2:2, 4:2:0, 4:1:1, grey), nearest chroma
  upsampling, interleaved and single-component scans.
  Colour: grey, YCbCr (JFIF), RGB (Adobe transform 0 /
  R,G,B ids), Adobe YCCK/CMYK. Decoded RGBA lands in
  the PNG image pool: fit, `scale=bilinear|nearest`,
  draw list, HTML BMP embed and wgpu upload unchanged.
- Example `examples/round11.tui` (+ html/png; art from
  stdlib-only `make_round11_image.py`, `*.jpg`
  gitignored like `*.png`). Tests: core 560 -> 575
  (libjpeg fixtures embedded: 4:4:4/4:2:0/grey/restart/
  CMYK/solid within tolerance of libjpeg, scale parity,
  HTML embed, progressive/12-bit/truncated errors).
  Partials: progressive (SOF2), arithmetic/lossless,
  12-bit and hierarchical JPEG are line-numbered
  compile errors; no colour management, EXIF
  orientation ignored, nearest (not fancy triangle)
  chroma upsampling.

## 0.14.0 — Round 10: embedded focus/slots/unmount (2026-12-22)

- **Embedded focus** (runtime prelude): click inside an
  instance / `instance.focus()` / `ui.focus()` focuses it
  (one per root, root click blurs); empty-id input/key
  dispatches route to its `ui.onInput`/`ui.onKey`, else
  the root; Tab/Shift+Tab cycle focusable instances then
  root; `ui.onFocus`/`ui.onBlur`/`ui.focused()`.
- **Slots**: `ui.embed` `children`/`slots` props spliced
  by `ui.slot()`/`ui.slot("name", fallback)` or static
  `{{slot}}`/`{{slot:name}}`; slot ids stay the parent's.
- **Unmount**: `instance.unmount()`/`ui.unmount(key)`,
  idempotent, `ui.onUnmount` children-first, instance
  timers cleared, dropped from routing/broadcasts/focus;
  re-embed same key = fresh. Parent stops rendering it
  (declarative embed left in template re-creates fresh).
- Demo `runtime/demo/focus-demo.js` + `note.tui`;
  example `examples/round10.tui` (+ html/png). Tests:
  runtime imports 18 -> 26. Partials: no declarative
  children-block syntax, instance-granular focus (no
  per-field scene focus state). JPEG still queued
  (embedded focus/slots/unmount was the faster clean
  round).

## 0.13.0 — Round 9: wgpu texture cache + dirty-rect (2026-12-22)

- **Texture caching**: atlas/image textures cached in
  `Gpu` by content key (dims + format tag + length +
  FNV-1a/SipHash of uploaded premultiplied bytes), LRU
  64 entries / 32 MiB, oversize never cached;
  `cache_stats()` / `clear_texture_cache()`. Unchanged
  re-`prepare` uploads nothing; changed pixels are a
  different key, never stale.
- **Dirty-rect repaint**: `paint_dirty` repaints only
  dirty rects of a host-retained frame (scissored
  replace-blend clear to transparent, then intersecting
  batches scissored to clip ∩ dirty; outside batches
  draw nothing). `coalesce_dirty` exact-cover merges,
  `plan_dirty` headless plan; overlapping/non-positive
  rects are typed errors, empty dirty `Ok(0)`. Draw list
  must repaint the dirty region fully. Example
  `examples/round9.tui` (+ html/png).
- Tests: tokui-wgpu 8 -> 11 (coalesce/plan + LRU
  headless; dirty+cache on a real adapter, loud
  no-adapter fallback asserted in the sandbox — no fake
  GPU claim, HD 4600 proof still owed). Partials: host
  owns frame retention + dirty tracking, no draw-list
  auto-diffing.

## 0.12.0 — Round 8: overscroll bounce (2026-12-22)

- **Overscroll**: drag/fling past a scroll bound
  rubber-bands at 1/3 rate (cap 24..72px, third of the
  viewport), clamped offset/thumb stay honest,
  `tu_scroll_overscroll` / `tu_scroll_release` (Tok/C/
  Rust), tick springs back (~90ms), flinging reads 1
  through the spring, manual scroll cancels, stop snaps
  back. Short content and virtual lists included.
  Example `examples/round8.tui` (+ html/png).
- Tests: core 551 -> 560 (Tok lib 126 -> 133, C lib
  54 -> 56). Packed version fixed 900 -> 1200 (stale
  since 0.9.0). Partials: vertical only, HTML native
  overscroll, no pull-to-refresh hook.

## 0.11.0 — Round 7: wgpu scale/offset + composite (2026-12-22)

- **Transform + paint_at**: uniform scale (0.05..16,
  validated) + origin into any target size, `clear=false`
  composite layers, `render_rgba_at`/`render_layers`,
  transformed/clamped scissor clips (`transform_clip`),
  SDF AA fringe = one target pixel, glyphs nearest-texel.
  Instance buffer cached in `prepare` (was per-paint).
  `paint_tdl IN OUT SCALE OX OY` demo; example
  `examples/round7.tui` (chrome-shaped layer).
- Tests: tokui-wgpu 6 -> 8 (transform/clip headless;
  scaled+composite render on a real adapter, loud
  no-adapter fallback asserted in the sandbox — no fake
  GPU claim, HD 4600 proof still owed). Partials: no
  rotation/non-uniform, textures re-upload per prepare,
  no dirty-rect repaint.

## 0.10.0 — Round 6: table rowspan + wgpu painter (2026-12-22)

- **Table rowspan**: `cell rowspan=1..12` with occupancy
  placement (reserved column in following rows, following
  cells shift right, colspan+rowspan blocks, `h=` deficit
  distributes across the span, `w=` fixes the reserved
  column, spanned paint after row backgrounds), group
  sort in `tu_table_sort` (span never torn apart, covering
  cell answers sort lookup), HTML `rowspan="N"`.
  Line-numbered errors: past the last row, crossing
  head/body. Example `examples/round6.tui` (+ html/png).
- **wgpu painter subset** (`crates/tokui-wgpu`, scope in
  `docs/wgpu-painter.md`): `.tdl` v1/v2 parser with Tok
  caps/rejections, instanced-quad lowering, one pipeline,
  fragment SDF coverage matching the CPU formula, glyph
  atlas + premultiplied image textures, clip scissors,
  adapter logged by name/backend, loud typed error +
  CPU fallback when no adapter (Erin hardware-GPU rule).
  Sandbox: compile + tests + WGSL validation + fallback;
  on-box HD 4600 render proof owed.
- Tests: core suite 551 passed (11 new r6 checks), Tok
  lib 126 (2 new), C lib 54, cargo tokui 1+1 doc,
  tokui-wgpu 6. Honest partials: no rowspan=0, sort keys
  a group by its first row, wgpu target must equal
  viewport (no scale/composite yet), textures re-upload
  per prepare, non-sRGB target required for CPU bytes.

## 0.9.0 — Round 5: PNG decode + bilinear scaling (2026-12-22)

- **PNG decode, pure Tok, no external deps**: chunk walk
  with CRC-32 verification, zlib/DEFLATE inflate (stored,
  fixed- and dynamic-Huffman, Adler-32 verified), all
  five scanline filters, Adam7 interlace. Colour types
  0/2/3/4/6 at every allowed bit depth (1/2/4/8/16);
  16-bit keeps the high byte, sub-byte grey scales to
  0-255, tRNS honoured (0/2/3), PLTE for palette.
  Ancillary chunks ignored (no colour management), APNG
  default frame only, unknown critical chunks / preset
  dictionary / interlace >1 / files >8 MiB are
  line-numbered compile errors. Same caps as PPM/PAM
  (64 images, 1024px/side, 524,288px total); decoded
  pixels travel in the draw list like before.
- **Bilinear scaling**: `image ... scale=bilinear`
  (default) / `scale=nearest` (pixel-art opt-in, the old
  behaviour). Premultiplied 2x2 blend, edge-clamped to
  the src rect, exact at 1:1. Filter rides scene +
  draw JSON (`"scale"`), `.tdl` byte 29 (0 nearest =
  legacy value, so old files paint unchanged; 1
  bilinear; >1 rejected), HTML `image-rendering:
  auto/pixelated`, canvas smoothing; compositing
  preserves it.
- **Image table queries**: `tu_image_w/h/alpha(i)`
  (C `tokui_image_*`, Rust `images()`/`image_size(i)`).
  Example `examples/round5.tui` (+ html/png, art from
  `examples/make_round5_image.py`). Tests: suite
  492 -> 538, Tok lib 120 -> 124, C lib 49 -> 54,
  cargo 1+1 doc. Honest partials: no JPEG, no PNG colour
  management, APNG first/default frame only, bilinear
  is point-sampled (big downscales alias, no mipmaps).

## 0.8.0 — Round 4: colspan/momentum/clipboard/IME (2026-12-22)

- **Table colspan**: `cell colspan=1..12`, span-aware
  layout/sort, HTML `colspan=`; rowspan still owed.
- **Momentum scroll**: `tu_scroll_fling/tick/velocity/
  flinging/stop` (Tok/C/Rust), ~325ms decay, dies at
  bounds, manual scroll cancels; no bounce.
- **Clipboard + edit ops**: core clipboard buffer
  (host syncs OS), `tu_edit_copy/cut/paste/insert/
  backspace`, `tu_value`; byte indices.
- **IME seam**: `tu_ime_begin/update/commit/cancel`,
  Turquoise underlined composition preview at caret;
  HTML `tokui-ime`/`tokui-clipboard` events.
  Example `examples/round4.tui` (+ html/png).
  Tests: core 476 -> 492, Tok lib 111 -> 120, C lib
  46 -> 49, cargo 1+1. Honest partials: no rowspan,
  no overscroll bounce, OS clipboard/IME ownership is
  the host's, composition overlays instead of reflowing.

## 0.7.0 — general drag-and-drop (2026-12-21)

- **Drag-and-drop** (Erin: "we should implement that"):
  `draggable` / `dropzone` flags on any node (both need
  `id=`, a node may be both for reorderable items),
  `drag-type=` / `drag-data=` payload, `accept=` type
  filter, `dragging` / `drop-over` static states.
  Native: Turquoise grip dots, dropzone outline,
  drop-over highlight, Violet dragging outline, live
  ghost panel at the pointer. Host session
  `tu_drag_begin/begin_at/move/drop/cancel`,
  source/target/type/data getters, `insert_index`,
  `apply_reorder` (sibling midpoint insert / container
  append + relayout), `tu_drop_*` last-drop record —
  mirrored in C ABI and Rust crate (`DragInfo`).
  HTML: HTML5 drag + keyboard pick-up/drop, DOM
  reorder, bubbling `tokui-drop` CustomEvent,
  aria-grabbed/dropeffect. Draggable/dropzone join
  focus order. Example `examples/drag.tui` (+ png/html).
  Tests: core 461 -> 476, Tok lib 104 -> 111, C lib
  45 -> 46. Honest partials: one payload type per
  node, no OS file drag-in, no drag auto-scroll,
  ghost is a labelled panel not a subtree snapshot.

## 0.6.0 — Round 3: split/caret/context-menu/tooltip-delay/scroll-input/tree/table host APIs + 12px window (2026-12-21)

- **Round 3: split pane, caret/selection, triggered
  context menu, tooltip delay, scroll input, tree/table
  host APIs** (42 primitives): `split ratio=32 dir=row|col
  { a b }` (8px handle, Turquoise grips, Violet hover;
  HTML separator handle with pointer-drag + arrow keys),
  `caret=`/`sel-start=`/`sel-end=` on input/textarea
  (Indigo selection, blinking Turquoise caret on the
  `tu_set_time` clock; HTML `setSelectionRange`),
  `contextmenu for=<id>` (hidden overlay, no layout space,
  right-click trigger in HTML, `tu_contextmenu_show/hide`),
  `tooltip delay=ms` (bubble waits for hover/focus + delay,
  layout space reserved; `tu_hover_begin/end`), wheel/
  touch/page scroll + scrollbar-thumb geometry
  (`tu_scroll_wheel/drag/page/by/thumb_y/thumb_h/
  to_thumb`), `tu_tree_toggle/set`, `tu_split_ratio/set/
  dir/handle`, stable numeric-aware `tu_table_sort`, and
  `tu_caret_set/caret/sel_start/sel_end/caret_at`. All
  mirrored in the C ABI (`tokui_*`) and Rust crate.
  Example `examples/round3.tui`. Core tests 413 -> 461,
  Tok lib 89 -> 104, C lib 36 -> 45. Honest partials:
  caret indices are byte offsets into `value=` (monospace
  measure), no IME/clipboard, no momentum scrolling, no
  colspan/rowspan, HTML split drag does not write back to
  a host, CPU raster still the reference painter.
- **Main window 12px + outline clipping fix** (Erin,
  2026-12-21): window/dialog radius 12px, floating or
  maximized (HTML `max` class) alike; a maximized
  window paints inset 2px and the grey outline is
  re-stroked after the titlebar and children paint
  (HTML 2px margin + inset box-shadow) so neither the
  viewport edge nor square content clips the curve. Dock keeps
  16px (`R_DOCK`).

## 0.5.0 — Round 2: data/a11y/animation/scroll widgets + rounded corners (2026-12-21)

- **Slightly rounded corners by default** (Erin, 2026-12-21):
  radius scale 6/8/12/16px (small/controls/panels/windows)
  native + HTML; table rows/selected cells inset rounded.

- **Data widgets** (41 primitives): `table`/`cell` (row head,
  semantic HTML, zebra), `tree`/`tnode` (open/sel, closed
  hides), `tooltip`, `contextmenu`/`sep`. Example
  `examples/data.tui`.
- **Accessibility + keyboard**: HTML roles/aria, `aria=`/
  `role=` props, roving tabindex, native `focused` ring,
  `tu_focus_next/prev/index_of_id` (Tok/C/Rust),
  `hide-under=`/`hide-over=`, `fg=`/`bg=#RRGGBB`.
  Example `examples/a11y.tui`.
- **Animation + states**: `tu_set_time(ms)`/`--time` clock,
  time-driven spinner + `phase=`, indeterminate bare
  `progress`, `hover`/`pressed` native+HTML, transitions,
  reduced-motion. Example `examples/states.tui`.
- **Scroll + virtual list**: `scroll y=` native scrollbar,
  clip-correct hit/focus, `vlist`/`list virtual` spacer
  HTML, `tu_scroll_*` (Tok/C/Rust). Example
  `examples/scroll.tui`. Combined: `examples/round2.tui`.
- Core tests 280 -> 411; runtime 174, imports 15, host
  contract 96 unchanged/green.

## 0.4.0 — form widgets, hit-test/focus, iOS + Android hosts, imports (2026-12-21)

- **Form widgets** (34 primitives): `checkbox`, `radio`,
  `select` (item children, `value=`/placeholder selection),
  `textarea` (`rows=`, wrapped value/placeholder), plus
  `disabled` on any control and `name=`/`value=`/
  `placeholder=` props (`checked` aliases `on`). HTML is real
  form elements — label-wrapped native inputs driven by
  `:checked`, `<select>`/`<option>`, switch-role toggle,
  slider/progress ARIA — native paint follows the identity
  state rule (greyed outline, Vibrant Indigo checked, dim
  disabled, turquoise select chevron). Select/radio-group
  mistakes are line-numbered compile errors. Also fixed: a
  leaf with `w=` but no `h=` collapsed to height −1
  (button/input/select/textarea); intrinsic height now stands.
  Example: `examples/form.tui`.

- **Hit-testing + focus order** (library API): native
  `tu_hit_test(x, y)` on the last compiled component —
  last `id=` candidate in paint order wins (deepest/
  topmost, later `stack` child covers earlier), half-open
  box, effective clip (viewport + scroll/overflow-clipping
  ancestors, the paint rule), unnamed nodes never block,
  window/dialog title controls synthetic at the runtime
  host's geometry (`tu_hit_control` 1/2/3 = minimize/
  maximize/close, id may be empty). Result via
  `tu_hit_id/kind/node/control/x/y/w/h/depth`; miss is a
  value, not an error; after `tu_parse_tdl`/composite
  (no node tree) every point misses. Focus order from the
  same walk: `tu_focus_count`, `tu_focus_id/kind/node(i)`
  for button/input/toggle/slider/tab/item/checkbox/radio/select/textarea with `id=`.
  Mirrored in the C ABI (`tokui_hit_*`, `tokui_focus_*` in
  tokui.h) and the Rust crate (`Tokui::hit_test ->
  Option<Hit>`, `Tokui::focusables`). Hosts (runtime, gist
  wrapper, Pluto chrome later) no longer scan scene JSON
  to dispatch clicks. Semantics in SPEC.md "Library".

- **iPhone/iPadOS host stage 1** (`hosts/ios_uikit.m`):
  UIKit host — UIWindow/UIView CGImage blit, touch/Pencil
  with stable ids, iPad indirect pointer, hardware keys
  (UIPress HID usages) + software-keyboard committed text
  (UIKeyInput), rotation/split-view/scale RESIZE, safe-area
  and keyboard-height insets, UIPasteboard clipboard,
  `ios/Info.plist` template. Host provides `main()`, app
  provides `tokui_ios_entry()`; `tokui_host_run` returns
  (UIKit owns the loop) and quit only delivers the QUIT
  event. Cursor/scroll/UIScene are stage 2. Proof:
  stub-UIKit-header syntax harness
  (`hosts/tests/run_ios_fake.sh`) + contract-test key
  checks; Xcode compile, signing and device run still owed.
  Demo `.app` waits on a Tok arm64-ios target.

- **Component imports / embed** (runtime): a component can
  embed another component file by path —
  `ui.embed("counter.tui", {key:"a", label:"Apples"})` in
  logic, or a declarative `embed "counter.tui" key=a
  label="Apples"` node in template source. Multiple
  instances with independent state (sibling `.js` evaluated
  fresh per instance), props via `ui.props` / `setProps` /
  `{{prop}}` substitution for logic-free `.tui`, ids
  namespaced per instance (`main--a--inc`) with click
  routing to the owning instance, visible error panels for
  import cycles and missing files. Demo in
  `runtime/demo/embed-demo.*`; tests in
  `runtime/tests/test_imports.py` + `run_tests.py`. Also
  fixes the runtime build against current tok-js/tokc
  (missing `tok_wasm_*`/`tok_jit_supported` host symbols,
  duplicate `tok_init` between host and `--lib` objects).

- **Android host stage 1** (`hosts/android_ndk.c`): pure-C
  NativeActivity host — RGBA_8888 surface blit (565 converts),
  resize + density scale, multi-touch, mouse/wheel, hardware
  keys (BACK = Escape) with synthesised text, clipboard via
  JNI ClipboardManager, manifest + CMake in `hosts/android/`.
  Soft-keyboard committed text and cursor are stage 2 (IME
  InputConnection shim / PointerIcon). Proof: fake-NDK
  sandbox harness, 84 checks (`hosts/tests/run_android_fake.sh`);
  real-NDK compile and device run still owed. Demo `.so`
  waits on a Tok aarch64-linux target.

- **Window control colours** (Erin, 2026-12-19): minimize
  vibrant blue line, maximize/unmaximize violet square
  outline, close red ring O — native + HTML alike.

- **Close control is a red ring** (Erin, 2026-12-18):
  window/dialog close is just a hollow red O — no X,
  no fill — native ring op and HTML border alike.

- **Vibrant identity colours** (Erin, 2026-12-18): tok-ui
  identity redone to Erin's vibrant set (Bright & Cool) —
  Violet #8F00FF, Indigo #4B0082, Turquoise #40E0D0,
  Vibrant Blue #0339F8, Vibrant Indigo #3C40C6 over cool
  greys, primitives -> semantics -> components, dark +
  light. Active = Vibrant Indigo fill, hover = Violet,
  focus/tab = muted turquoise, titlebar = Indigo depth;
  white text on dark, dark text on light (danger/ok/warn
  text now dark, AA). Pluto palette kept as documented
  legacy; PLUTO-PALETTE.md is the migration note for Pluto
  (Pluto tree untouched until Erin says).

- **Tok Mono everywhere** (Erin, 2026-12-16): the native
  rasterizer/shell now paint Tok Mono, our own font from
  RustyIDE (`docs/TOK-FONT.md`, c2360ec), replacing the 5×7
  bitmap font. Stroke source ported into `gen_font.py`, which
  generates `font.tok` (10×20px at scale 2, 15×30px heading);
  advance (12/18px), line steps, wrap and ellipsis measure are
  unchanged. All 95 printable glyphs pairwise-distinct at both
  scales (tested), dotted `0` / broken `|` / hooked `l` /
  barred `I` survive. Non-ASCII bytes paint a visible
  placeholder; `●` paints the identity dot. HTML/CSS font
  stack names `"Tok Mono"` first; no webfont embedded (not a
  TTF/OTF yet — that path lives RustyIDE-side).

## 0.3.0 — library packaging (2026-12-16)

- Packaged as a reusable library: `bash build.sh install
  [PREFIX]` (bin/tokui, lib/libtokui.a+.so, include/tokui.h,
  share/tok-ui/{components,shell,examples,docs},
  lib/pkgconfig/tokui.pc), uninstall, source dist tarball
  + sha256. Examples per audience (Tok/C/Rust/JS/agent);
  safe Rust crate at `crates/tokui`.
- Version everywhere: VERSION, `tokui --version`,
  `tu_version()`/`tokui_version()` (packed + string).
- tok-ui visual identity tokens (RustyIDE
  docs/TOK-UI-IDENTITY.md): greyed outline non-active,
  softer blue/purple active, vibrant hover (#3E88FF /
  #B44DFF), deep #161616, dark text on purple.

### Stages in this release

- Layout/style: 30 primitives, grid/flex, Pluto palette
  tokens, 4px spacing, HTML+CSS + native JSON scene.
- Draw list v1/v2 + CPU rasterizer (SDF corners, glyph
  atlas, SWAR blend, image_blit), binary `.tdl`.
- Text wrap/shrink with visible ellipsis; real images
  (PPM/PAM decoded in Tok, fit contain/cover/fill).
- Component runtime: .tui + tok-js logic, services.call
  capability Promises, token host-side, denial visible.
- Shell v1: taskbar/launcher/terminal/files/sysinfo,
  multi-component, timers, host focus/z-order.
- Window management: drag/resize/minimize/maximize/close,
  snap + ghost, right-side Windows controls (green line,
  yellow square outline, red circle+X), Pluto + purple.
- tokui as a library: `tu_*` Tok API, C ABI `--lib`
  object with own arena, in-memory composite + component
  store, `--shellout` fallback, byte-identical parity.
- Live mode + PTY terminal: rust-shell-host protocol v1
  framed RGBA, real `/bin/sh` PTY, multi-root grants.
- AGENTIC A1 "see it / stop it": agent door, structured
  state snapshot/diffs, scoped attributed dispatch,
  badge/cursor/STOP overlay, audit with visible denials.
- AGENTIC A2 "trust it": approval cards
  (Once/15m/1h/Session, Deny/Never), time-boxed grants,
  expiry + re-request, Settings → Agents with revoke.

## 0.2.0 — Tok family baseline

Stages 1+2 (layout, draw list, rasterizer) first pushed to
Erinsahootie/tok-ui; runtime/shell followed. Pre-0.3.0
history is in git, not reconstructed here.
