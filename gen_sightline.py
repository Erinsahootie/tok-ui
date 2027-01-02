#!/usr/bin/env python3
"""Regenerate sightline.tok: Sightline glyph bitmaps for tok-ui.

Sightline is a house monospace font (2026-12-16, designed
for AI/human screenshot readability; see fonts/SIGHTLINE-NOTES.md).
Source of truth is fonts/Sightline.ttf (v1.1, sha256
17b7ff7299e9d7027528d20bd400c93f97d7b468e4cf6fa6e8dba6d41d4afd46).
This script rasterizes it into the same cells Tok Mono uses
(font.tok / gen_font.py): scale 2 = 10x20px, scale 3 = 15x30px,
advance unchanged 12px / 18px, so either font can be selected
(font_select / tu_set_font / --font) with identical layout.

Fitting: Sightline advance is 600/1000em, ascent 800, descent
-260. Font size 17px (scale 2) / 25px (scale 3) puts the advance
at ~10px / 15px (the cell width); baseline sits at y=15 / 22,
matching Tok Mono's baseline so mixed lines align. Glyphs render
8x supersampled and downscale; a pixel is ink at >=50% coverage
for shape queries, and the downscaled coverage itself is kept
as packed 4-bit alpha (gamma-lifted for stem darkening) for
painting, matching Tok Mono's coverage tables.

Codes 32..126 printable ASCII from the TTF, 127 = placeholder
box for any other byte, 128 = identity dot (U+25CF), same
contract as font.tok. Asserts all 95 printable bitmaps are
pairwise distinct at both scales before writing.

Run: python3 gen_sightline.py  (rewrites sightline.tok)
Needs Pillow. Do not edit sightline.tok by hand.
"""
import os, sys

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    sys.exit("gen_sightline.py needs Pillow (pip install pillow)")

HERE = os.path.dirname(os.path.abspath(__file__))
TTF = os.path.join(HERE, "fonts", "Sightline.ttf")
OUT = os.path.join(HERE, "sightline.tok")
SS = 8  # supersample factor

# scale -> (cell w, cell h, font size px, baseline y)
SCALES = {2: (10, 20, 17, 15), 3: (15, 30, 25, 22)}


def raster(code, scale):
    """Rasterises one glyph into bitmap rows."""
    w, h, size, baseline = SCALES[scale]
    img = Image.new("L", (w * SS, h * SS), 0)
    d = ImageDraw.Draw(img)
    if code == 127:  # placeholder box
        m = SS
        d.rectangle([m, 3 * SS, w * SS - m - 1, h * SS - 3 * SS - 1],
                    outline=255, width=SS)
    elif code == 128:  # identity dot
        r = 3 * SS if scale == 2 else 4 * SS
        cx, cy = w * SS // 2, h * SS // 2
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
    elif code != 32:
        font = ImageFont.truetype(TTF, size * SS)
        # anchor "ls": left-baseline; centre the 600-unit advance
        # in the cell: advance px = 0.6*size, offset half the slack
        adv = 0.6 * size
        x = (w - adv) / 2.0
        d.text((x * SS, baseline * SS), chr(code), font=font,
               fill=255, anchor="ls")
    small = img.resize((w, h), Image.LANCZOS)
    gamma = 0.80 if scale == 2 else 0.85
    rows, alphas = [], []
    for y in range(h):
        bits = packed = 0
        for x in range(w):
            v = small.getpixel((x, y))
            if v >= 128:
                bits |= 1 << (w - 1 - x)
            level = round(((v / 255.0) ** gamma) * 15)
            packed |= level << (4 * (w - 1 - x))
        rows.append(bits)
        alphas.append(packed)
    return rows, alphas


def sdf_rows(code):
    """Packed 4-bit signed distance at 15x30, same encoding
    as font.tok (sd units = level/15*1.5 - 0.75). Distance
    transform (two-pass chamfer) of the 4x supersampled
    outline mask, converted to cell units (15x30 cell =
    10x20 units, so 1.5px per unit at this resolution)."""
    w, h, ss = 15, 30, 4
    size, baseline = 25, 22  # scale-3 cell metrics
    img = Image.new("L", (w * ss, h * ss), 0)
    d = ImageDraw.Draw(img)
    if code == 127:
        m = ss
        d.rectangle([m, 4 * ss, w * ss - m - 1, h * ss - 4 * ss - 1],
                    outline=255, width=ss)
    elif code == 128:
        r = 4 * ss
        cx, cy = w * ss // 2, h * ss // 2
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
    elif code != 32:
        font = ImageFont.truetype(TTF, size * ss)
        adv = 0.6 * size
        x = (w - adv) / 2.0
        d.text((x * ss, baseline * ss), chr(code), font=font,
               fill=255, anchor="ls")
    mask = [[img.getpixel((x, y)) >= 128 for x in range(w * ss)]
            for y in range(h * ss)]
    def chamfer(want):
        """Return chamfer distances to pixels matching want."""
        INF = 1e9
        dist = [[0.0 if mask[y][x] == want else INF
                 for x in range(w * ss)] for y in range(h * ss)]
        for y in range(h * ss):
            for x in range(w * ss):
                if dist[y][x] == 0:
                    continue
                best = dist[y][x]
                if x > 0: best = min(best, dist[y][x - 1] + 1)
                if y > 0: best = min(best, dist[y - 1][x] + 1)
                if x > 0 and y > 0:
                    best = min(best, dist[y - 1][x - 1] + 1.414)
                if x + 1 < w * ss and y > 0:
                    best = min(best, dist[y - 1][x + 1] + 1.414)
                dist[y][x] = best
        for y in reversed(range(h * ss)):
            for x in reversed(range(w * ss)):
                if dist[y][x] == 0:
                    continue
                best = dist[y][x]
                if x + 1 < w * ss: best = min(best, dist[y][x + 1] + 1)
                if y + 1 < h * ss: best = min(best, dist[y + 1][x] + 1)
                if x + 1 < w * ss and y + 1 < h * ss:
                    best = min(best, dist[y + 1][x + 1] + 1.414)
                if x > 0 and y + 1 < h * ss:
                    best = min(best, dist[y + 1][x - 1] + 1.414)
                dist[y][x] = best
        return dist
    inside = chamfer(False)   # distance to nearest outside
    outside = chamfer(True)   # distance to nearest inside
    rows = []
    for y in range(h):
        packed = 0
        for x in range(w):
            cx, cy = x * ss + ss // 2, y * ss + ss // 2
            if mask[cy][cx]:
                sd = (inside[cy][cx] - 0.5) / ss / 1.5
            else:
                sd = -(outside[cy][cx] - 0.5) / ss / 1.5
            sd = max(-0.75, min(0.75, sd + 0.06))  # stem darkening
            level = round((sd + 0.75) / 1.5 * 15)
            packed |= level << (4 * (w - 1 - x))
        rows.append(packed)
    return rows


def main():
    """Program entry point."""
    tables = {}
    for scale in (2, 3):
        glyphs = {}
        alphas = {}
        for c in range(32, 129):
            rows, packed = raster(c, scale)
            glyphs[c] = tuple(rows)
            alphas[c] = tuple(packed)
        printable = [glyphs[c] for c in range(32, 127)]
        assert len(set(printable)) == 95, \
            f"scale {scale}: printable glyphs not pairwise distinct"
        assert glyphs[127] not in printable and any(glyphs[127])
        assert glyphs[128] not in printable and any(glyphs[128])
        tables[scale] = glyphs
        tables[(scale, "alpha")] = alphas
        if scale == 2:
            tables["sdf"] = {c: tuple(sdf_rows(c))
                              for c in range(32, 129)}
        assert len({alphas[c] for c in range(32, 127)}) == 95
    with open(OUT, "w") as f:
        f.write("""// Sightline glyph bitmaps, generated by gen_sightline.py
// from fonts/Sightline.ttf (2026-12-16; design
// notes in fonts/SIGHTLINE-NOTES.md). Do not edit by hand;
// re-run gen_sightline.py. Same cells/advance as Tok Mono
// (font.tok): scale 2 = 10x20, scale 3 = 15x30, bit (w-1)
// is leftmost. Codes 32..126 printable ASCII, 127 =
// placeholder, 128 = identity dot (U+25CF).
// g_sight2[(code-32)*20 + row], g_sight3 likewise x30.

// Packed 4-bit signed distance, 15x30, as in font.tok.
g_ssdf := alloc(i64, 97 * 80)

fn sightline_init() {
""")
        for scale, name in ((2, "g_sight2"), (3, "g_sight3")):
            h = SCALES[scale][1]
            for code in range(32, 129):
                if scale == 2:
                    for row, packed in enumerate(tables["sdf"][code]):
                        if packed:
                            idx = (code - 32) * 30 + row
                            f.write(f"  g_ssdf[{idx}] = {packed}\n")
        f.write("""}

// 1 if pixel (x, y) of Sightline glyph `code` at `scale`
// is ink. Codes outside 32..128 map to the placeholder.
fn sightline_bit(code:i64, scale:i64, x:i64, y:i64) -> i64 {
  if sightline_alpha(code, scale, x, y) >= 128 { ret 1 }
  ret 0
}

// Signed distance (x100 cell units) bilinearly sampled
// from the packed 15x30 field; see glyph_sdf in font.tok.
fn sightline_sdf(code:i64, ux:i64, uy:i64) -> i64 {
  c := code
  if c < 32 || c > 128 { c = 127 }
  fx := ux * 3 / 2 - 50
  fy := uy * 3 / 2 - 50
  x0 := fx / 100
  y0 := fy / 100
  if fx < 0 { x0 = -1 }
  if fy < 0 { y0 = -1 }
  tx := fx - x0 * 100
  ty := fy - y0 * 100
  v00 := ssdf_level(c, x0, y0)
  v10 := ssdf_level(c, x0 + 1, y0)
  v01 := ssdf_level(c, x0, y0 + 1)
  v11 := ssdf_level(c, x0 + 1, y0 + 1)
  top := v00 * (100 - tx) + v10 * tx
  bot := v01 * (100 - tx) + v11 * tx
  lvl := (top * (100 - ty) + bot * ty) / 10000
  ret lvl * 10 - 75
}
fn ssdf_level(c:i64, x:i64, y:i64) -> i64 {
  if x < 0 || x >= 15 || y < 0 || y >= 30 { ret 0 }
  ret (g_ssdf[(c - 32) * 30 + y] >> (4 * (14 - x))) & 15
}

// Coverage alpha 0..255 for Sightline glyph pixel (x, y),
// precomputed by gen_sightline.py; see glyph_alpha in font.tok.
fn sightline_alpha(code:i64, scale:i64, x:i64, y:i64) -> i64 {
  if x < 0 || x >= 5 * scale || y < 0 || y >= 10 * scale { ret 0 }
  sd := sightline_sdf(code, (2 * x + 1) * 100 / scale,
                      (2 * y + 1) * 100 / scale)
  cov := 50 + sd * scale / 2
  if cov <= 0 { ret 0 }
  if cov >= 100 { ret 255 }
  a := cov * 255 / 100
  ret a + a * (255 - a) / 512
}
""")
    print(f"wrote {OUT}: 95 printable distinct at scale 2 and 3")


if __name__ == "__main__":
    main()
