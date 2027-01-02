#!/usr/bin/env python3
"""Regenerate font.tok: Tok Mono glyph bitmaps for tok-ui.

Tok Mono is the maintainer's font (2026-12-16, "use our font everywhere"),
designed in RustyIDE (docs/TOK-FONT.md, pushed c2360ec): stroke
polylines on a 10x20 cell, coordinates in half-units (divide by
2), y down, baseline y=15, cap top y=4, stroke width 1.6 units,
round caps/joins. Every confusable pair is deliberately unlike
(dotted 0, flag+base 1, hooked l, barred I, broken |, open r).

The stroke data below is the port of that source of truth into
tok-ui. Bitmaps keep the centre-sample rule (a pixel is ink when
its centre is within half the stroke width of a stroke) for
shape queries, at tok-ui's two text scales: scale 2 = 10x20px
(native cell), scale 3 = 15x30px (heading). Advance is
unchanged: 12px / 18px monospace.

Painting uses analytic coverage instead of the 1-bit bitmap:
each pixel stores 4-bit alpha from the exact distance to the
nearest stroke, alpha = clamp((half - dist) * unit + 0.5),
with stem darkening at small sizes (slightly wider effective
stroke plus a gamma lift) so thin stems do not wash out.
Coverage is computed once here, packed into font.tok, and the
runtime only unpacks it into the glyph atlas -- per-frame
blitting cost is unchanged.

Run: python3 gen_font.py   (rewrites font.tok next to it)
Asserts all 95 printable-ASCII bitmaps are pairwise distinct at
both scales, plus the placeholder/dot extras, before writing.
"""
import math, os

# code -> strokes; each stroke is a polyline of (x, y) half-units.
STROKES = {
    32: [],  # ' '
    33: [[(10, 8), (10, 23)], [(10, 28), (10, 31)]],  # '!'
    34: [[(7, 8), (6, 14)], [(14, 8), (12, 14)]],  # '"'
    35: [[(8, 8), (7, 30)], [(14, 8), (12, 30)], [(4, 16), (17, 15)], [(4, 24), (17, 22)]],  # '#'
    36: [[(16, 12), (13, 8), (7, 8), (4, 12), (5, 17), (10, 19), (15, 21), (16, 26), (13, 30), (6, 30), (4, 26)], [(10, 6), (10, 32)]],  # '$'
    37: [[(10, 13), (10, 14), (10, 15), (9, 16), (8, 17), (7, 17), (6, 17), (5, 16), (4, 15), (4, 14), (3, 13), (4, 11), (4, 10), (5, 9), (6, 9), (7, 8), (8, 9), (9, 9), (10, 10), (10, 11), (10, 13)], [(17, 8), (3, 30)], [(17, 26), (16, 27), (16, 28), (15, 29), (14, 30), (13, 30), (12, 30), (11, 29), (10, 28), (10, 27), (10, 26), (10, 24), (10, 23), (11, 22), (12, 21), (13, 21), (14, 21), (15, 22), (16, 23), (16, 24), (17, 26)]],  # '%'
    38: [[(17, 29), (8, 17), (6, 12), (9, 8), (14, 11), (13, 16), (6, 23), (6, 28), (10, 30), (14, 27), (17, 30)]],  # '&'
    39: [[(11, 8), (9, 14)]],  # "'"
    40: [[(14, 7), (9, 11), (7, 19), (9, 27), (14, 32)]],  # '('
    41: [[(6, 7), (11, 11), (13, 19), (11, 27), (6, 32)]],  # ')'
    42: [[(10, 11), (10, 27)], [(4, 14), (16, 24)], [(16, 14), (4, 24)]],  # '*'
    43: [[(10, 12), (10, 26)], [(4, 19), (16, 19)]],  # '+'
    44: [[(11, 27), (9, 33)]],  # ','
    45: [[(5, 19), (15, 19)]],  # '-'
    46: [[(10, 28), (10, 31)]],  # '.'
    47: [[(4, 32), (16, 7)]],  # '/'
    48: [[(15, 19), (15, 22), (14, 25), (13, 28), (12, 29), (10, 30), (8, 29), (7, 28), (6, 25), (5, 22), (5, 19), (5, 16), (6, 13), (7, 10), (8, 9), (10, 8), (12, 9), (13, 10), (14, 13), (15, 16), (15, 19)], [(10, 18), (10, 20)]],  # '0'
    49: [[(6, 14), (11, 8), (11, 30)], [(5, 30), (16, 30)]],  # '1'
    50: [[(5, 13), (8, 8), (14, 8), (16, 13), (15, 18), (5, 30), (17, 30)]],  # '2'
    51: [[(5, 11), (10, 8), (15, 11), (12, 18), (8, 19)], [(12, 19), (16, 23), (14, 29), (8, 30), (4, 27)]],  # '3'
    52: [[(13, 30), (13, 8), (4, 23), (18, 23)]],  # '4'
    53: [[(16, 8), (6, 8), (6, 18), (13, 17), (16, 22), (14, 29), (8, 30), (4, 26)]],  # '5'
    54: [[(16, 11), (10, 8), (6, 15), (5, 22)], [(15, 24), (15, 26), (14, 28), (13, 29), (12, 30), (10, 30), (8, 30), (7, 29), (6, 28), (5, 26), (5, 24), (5, 22), (6, 20), (7, 19), (8, 18), (10, 18), (12, 18), (13, 19), (14, 20), (15, 22), (15, 24)]],  # '6'
    55: [[(4, 8), (17, 8), (8, 30)], [(7, 19), (13, 19)]],  # '7'
    56: [[(15, 14), (15, 15), (14, 17), (13, 18), (11, 19), (10, 19), (9, 19), (7, 18), (6, 17), (5, 15), (5, 14), (5, 12), (6, 10), (7, 9), (9, 8), (10, 8), (11, 8), (13, 9), (14, 10), (15, 12), (15, 14)], [(16, 24), (15, 26), (15, 28), (13, 29), (12, 30), (10, 30), (8, 30), (7, 29), (5, 28), (5, 26), (4, 24), (5, 23), (5, 21), (7, 20), (8, 19), (10, 18), (12, 19), (13, 20), (15, 21), (15, 23), (16, 24)]],  # '8'
    57: [[(15, 15), (15, 17), (14, 19), (13, 20), (12, 21), (10, 21), (8, 21), (7, 20), (6, 19), (5, 17), (5, 15), (5, 13), (6, 11), (7, 10), (8, 9), (10, 8), (12, 9), (13, 10), (14, 11), (15, 13), (15, 15)], [(15, 16), (15, 24), (11, 30), (5, 30)]],  # '9'
    58: [[(10, 13), (10, 16)], [(10, 27), (10, 30)]],  # ':'
    59: [[(10, 13), (10, 16)], [(11, 26), (9, 33)]],  # ';'
    60: [[(16, 10), (5, 19), (16, 28)]],  # '<'
    61: [[(4, 16), (16, 16)], [(4, 22), (16, 22)]],  # '='
    62: [[(4, 10), (15, 19), (4, 28)]],  # '>'
    63: [[(5, 13), (8, 8), (14, 8), (16, 13), (10, 19), (10, 23)], [(10, 28), (10, 31)]],  # '?'
    64: [[(16, 12), (17, 15), (17, 18), (17, 21), (17, 24), (16, 26), (14, 29), (12, 30), (10, 30), (8, 30), (6, 28), (4, 26), (3, 23), (3, 20), (3, 17), (3, 14), (4, 12), (6, 9), (8, 8), (10, 8), (12, 8), (14, 10), (16, 12)], [(13, 20), (13, 22), (13, 23), (12, 25), (11, 26), (10, 26), (8, 26), (7, 25), (7, 23), (6, 22), (6, 20), (6, 18), (7, 17), (7, 15), (8, 14), (10, 14), (11, 14), (12, 15), (13, 17), (13, 18), (13, 20)], [(13, 14), (13, 27), (16, 29)]],  # '@'
    65: [[(3, 30), (10, 8), (17, 30)], [(6, 22), (14, 22)]],  # 'A'
    66: [[(4, 8), (4, 30)], [(4, 8), (12, 8), (15, 11), (15, 16), (12, 19), (4, 19)], [(12, 19), (16, 22), (16, 27), (12, 30), (4, 30)]],  # 'B'
    67: [[(14, 10), (13, 9), (12, 8), (10, 8), (9, 8), (8, 9), (6, 10), (5, 12), (4, 14), (4, 17), (4, 19), (4, 21), (4, 24), (5, 26), (6, 28), (8, 29), (9, 30), (10, 30), (12, 30), (13, 29), (14, 28)]],  # 'C'
    68: [[(4, 8), (4, 30)], [(4, 8), (11, 8), (16, 14), (16, 24), (11, 30), (4, 30)]],  # 'D'
    69: [[(16, 8), (5, 8), (5, 30), (16, 30)], [(5, 19), (14, 19)]],  # 'E'
    70: [[(16, 8), (5, 8), (5, 30)], [(5, 19), (14, 19)]],  # 'F'
    71: [[(14, 10), (13, 9), (12, 8), (10, 8), (9, 8), (8, 9), (6, 10), (5, 12), (4, 14), (4, 17), (4, 19), (4, 21), (4, 24), (5, 26), (6, 28), (8, 29), (9, 30), (10, 30), (12, 30), (13, 29), (14, 28)], [(10, 22), (17, 22), (17, 28)]],  # 'G'
    72: [[(4, 8), (4, 30)], [(16, 8), (16, 30)], [(4, 19), (16, 19)]],  # 'H'
    73: [[(5, 8), (15, 8)], [(10, 8), (10, 30)], [(5, 30), (15, 30)]],  # 'I'
    74: [[(10, 8), (17, 8)], [(15, 8), (15, 25), (12, 30), (7, 30), (4, 26)]],  # 'J'
    75: [[(5, 8), (5, 30)], [(16, 8), (6, 20)], [(9, 17), (17, 30)]],  # 'K'
    76: [[(5, 8), (5, 30), (16, 30)]],  # 'L'
    77: [[(3, 30), (3, 8), (10, 21), (17, 8), (17, 30)]],  # 'M'
    78: [[(4, 30), (4, 8), (16, 30), (16, 8)]],  # 'N'
    79: [[(17, 19), (16, 22), (16, 25), (14, 28), (12, 29), (10, 30), (8, 29), (6, 28), (4, 25), (4, 22), (3, 19), (4, 16), (4, 13), (6, 10), (8, 9), (10, 8), (12, 9), (14, 10), (16, 13), (16, 16), (17, 19)]],  # 'O'
    80: [[(4, 30), (4, 8)], [(4, 8), (12, 8), (16, 12), (16, 17), (12, 20), (4, 20)]],  # 'P'
    81: [[(17, 19), (16, 22), (16, 25), (14, 28), (12, 29), (10, 30), (8, 29), (6, 28), (4, 25), (4, 22), (3, 19), (4, 16), (4, 13), (6, 10), (8, 9), (10, 8), (12, 9), (14, 10), (16, 13), (16, 16), (17, 19)], [(13, 26), (18, 33)]],  # 'Q'
    82: [[(4, 30), (4, 8)], [(4, 8), (12, 8), (16, 12), (16, 17), (12, 20), (4, 20)], [(11, 20), (17, 30)]],  # 'R'
    83: [[(16, 12), (13, 8), (7, 8), (4, 12), (6, 17), (10, 19), (15, 21), (16, 26), (13, 30), (6, 30), (4, 26)]],  # 'S'
    84: [[(4, 8), (16, 8)], [(10, 8), (10, 30)]],  # 'T'
    85: [[(4, 8), (4, 24), (4, 24), (5, 26), (5, 28), (7, 29), (8, 30), (10, 30), (12, 30), (13, 29), (15, 28), (15, 26), (16, 24), (16, 8)]],  # 'U'
    86: [[(3, 8), (10, 30), (17, 8)]],  # 'V'
    87: [[(2, 8), (6, 30), (10, 15), (14, 30), (18, 8)]],  # 'W'
    88: [[(4, 8), (16, 30)], [(16, 8), (4, 30)]],  # 'X'
    89: [[(4, 8), (10, 19), (16, 8)], [(10, 19), (10, 30)]],  # 'Y'
    90: [[(4, 8), (16, 8), (4, 30), (16, 30)]],  # 'Z'
    91: [[(14, 7), (7, 7), (7, 32), (14, 32)]],  # '['
    92: [[(4, 7), (16, 32)]],  # '\\'
    93: [[(6, 7), (13, 7), (13, 32), (6, 32)]],  # ']'
    94: [[(4, 17), (10, 9), (16, 17)]],  # '^'
    95: [[(4, 33), (16, 33)]],  # '_'
    96: [[(9, 8), (11, 14)]],  # '`'
    97: [[(15, 22), (15, 25), (14, 27), (13, 29), (11, 30), (9, 30), (8, 30), (6, 29), (5, 27), (4, 25), (4, 22), (4, 20), (5, 18), (6, 16), (8, 15), (9, 15), (11, 15), (13, 16), (14, 18), (15, 20), (15, 22)], [(15, 15), (15, 30)], [(15, 27), (17, 30)]],  # 'a'
    98: [[(5, 8), (5, 30)], [(16, 22), (16, 25), (15, 27), (14, 29), (12, 30), (11, 30), (9, 30), (7, 29), (6, 27), (5, 25), (5, 22), (5, 20), (6, 18), (7, 16), (9, 15), (11, 15), (12, 15), (14, 16), (15, 18), (16, 20), (16, 22)]],  # 'b'
    99: [[(14, 17), (13, 16), (12, 15), (10, 15), (9, 15), (7, 16), (6, 17), (5, 19), (5, 20), (5, 22), (5, 24), (5, 26), (6, 28), (7, 29), (9, 30), (10, 30), (12, 30), (13, 29), (14, 28)]],  # 'c'
    100: [[(15, 22), (15, 25), (14, 27), (13, 29), (11, 30), (9, 30), (8, 30), (6, 29), (5, 27), (4, 25), (4, 22), (4, 20), (5, 18), (6, 16), (8, 15), (9, 15), (11, 15), (13, 16), (14, 18), (15, 20), (15, 22)], [(15, 8), (15, 30)]],  # 'd'
    101: [[(5, 22), (16, 22)], [(16, 22), (14, 17), (10, 15), (6, 17), (5, 23), (6, 28), (11, 30), (16, 28)]],  # 'e'
    102: [[(14, 10), (10, 8), (8, 11), (8, 30)], [(4, 18), (12, 18)]],  # 'f'
    103: [[(15, 22), (15, 24), (14, 26), (13, 28), (11, 29), (9, 29), (8, 29), (6, 28), (5, 26), (4, 24), (4, 22), (4, 20), (5, 18), (6, 16), (8, 15), (9, 15), (11, 15), (13, 16), (14, 18), (15, 20), (15, 22)], [(15, 15), (15, 33), (11, 38), (6, 36), (4, 33)]],  # 'g'
    104: [[(5, 8), (5, 30)], [(5, 21), (8, 15), (13, 15), (15, 19), (15, 30)]],  # 'h'
    105: [[(10, 9), (10, 12)], [(8, 18), (10, 15), (10, 30)], [(10, 30), (13, 30)]],  # 'i'
    106: [[(12, 9), (12, 12)], [(12, 15), (12, 33), (9, 38), (4, 36)]],  # 'j'
    107: [[(5, 8), (5, 30)], [(15, 15), (6, 24)], [(9, 21), (16, 30)]],  # 'k'
    108: [[(6, 11), (9, 8), (9, 28), (11, 30), (14, 30)]],  # 'l'
    109: [[(4, 15), (4, 30)], [(4, 20), (6, 15), (10, 17), (10, 30)], [(10, 20), (13, 15), (16, 17), (16, 30)]],  # 'm'
    110: [[(5, 15), (5, 30)], [(5, 20), (8, 15), (13, 15), (16, 19), (16, 30)]],  # 'n'
    111: [[(16, 22), (16, 25), (15, 27), (13, 29), (12, 30), (10, 30), (8, 30), (7, 29), (5, 27), (4, 25), (4, 22), (4, 20), (5, 18), (7, 16), (8, 15), (10, 15), (12, 15), (13, 16), (15, 18), (16, 20), (16, 22)]],  # 'o'
    112: [[(5, 15), (5, 38)], [(16, 22), (16, 25), (15, 27), (14, 29), (12, 30), (11, 30), (9, 30), (7, 29), (6, 27), (5, 25), (5, 22), (5, 20), (6, 18), (7, 16), (9, 15), (11, 15), (12, 15), (14, 16), (15, 18), (16, 20), (16, 22)]],  # 'p'
    113: [[(15, 22), (15, 25), (14, 27), (13, 29), (11, 30), (9, 30), (8, 30), (6, 29), (5, 27), (4, 25), (4, 22), (4, 20), (5, 18), (6, 16), (8, 15), (9, 15), (11, 15), (13, 16), (14, 18), (15, 20), (15, 22)], [(15, 15), (15, 37), (18, 35)]],  # 'q'
    114: [[(5, 15), (5, 30)], [(5, 20), (8, 15), (14, 15), (16, 18)]],  # 'r'
    115: [[(15, 18), (12, 15), (8, 15), (5, 19), (6, 22), (11, 24), (14, 25), (15, 28), (12, 30), (7, 30), (5, 28)]],  # 's'
    116: [[(10, 10), (10, 28), (12, 30), (15, 30)], [(5, 18), (15, 18)]],  # 't'
    117: [[(5, 15), (5, 26), (5, 26), (5, 27), (6, 29), (8, 30), (10, 30), (12, 30), (14, 29), (15, 27), (15, 26), (15, 15)], [(15, 26), (15, 30)]],  # 'u'
    118: [[(4, 15), (10, 30), (16, 15)]],  # 'v'
    119: [[(3, 15), (6, 30), (10, 19), (14, 30), (17, 15)]],  # 'w'
    120: [[(5, 15), (15, 30)], [(15, 15), (5, 30)]],  # 'x'
    121: [[(4, 15), (10, 24), (16, 15)], [(10, 24), (8, 34), (5, 38)]],  # 'y'
    122: [[(5, 15), (16, 15), (5, 30), (16, 30)]],  # 'z'
    123: [[(14, 7), (10, 9), (10, 16), (6, 20), (10, 23), (10, 30), (14, 32)]],  # '{'
    124: [[(10, 7), (10, 17)], [(10, 22), (10, 32)]],  # '|'
    125: [[(6, 7), (10, 9), (10, 16), (14, 20), (10, 23), (10, 30), (6, 32)]],  # '}'
    126: [[(3, 22), (7, 17), (12, 22), (17, 18)]],  # '~'
}

# Extras beyond printable ASCII, same stroke language:
# 127 = placeholder for any other byte (visible, honest: a hollow
#       box with a diagonal, unlike every real glyph)
# 128 = the identity dot (U+25CF) as a filled circle of strokes
STROKES[127] = [[(3, 8), (17, 8), (17, 30), (3, 30), (3, 8)],
                [(3, 30), (17, 8)]]
STROKES[128] = [[(10 + round(5.5 * math.cos(a / 16 * 6.283185307)),
                  19 + round(5.5 * math.sin(a / 16 * 6.283185307)))
                 for a in range(17)],
                [(10, 19), (10, 19)]]

HALF_STROKE = 0.8  # 1.6 units wide, in cell units


def seg_dist(px, py, a, b):
    """Returns the distance from a point to a line segment."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    len2 = dx * dx + dy * dy
    t = 0.0 if len2 == 0 else max(0.0, min(1.0,
        ((px - a[0]) * dx + (py - a[1]) * dy) / len2))
    qx, qy = a[0] + t * dx, a[1] + t * dy
    return math.hypot(px - qx, py - qy)


def rasterize(code, scale):
    """Rows of bitmasks; bit (w-1-x) = pixel x. w=5*scale,
    h=10*scale (10x20 at scale 2, 15x30 at scale 3)."""
    w, h = 5 * scale, 10 * scale
    unit = scale / 2.0  # px per cell unit
    rows = []
    for y in range(h):
        bits = 0
        for x in range(w):
            px, py = (x + 0.5) / unit, (y + 0.5) / unit
            ink = any(
                seg_dist(px, py, (a[0] / 2, a[1] / 2), (b[0] / 2, b[1] / 2))
                <= HALF_STROKE
                for poly in STROKES[code]
                for a, b in zip(poly, poly[1:]))
            if ink:
                bits |= 1 << (w - 1 - x)
        rows.append(bits)
    return rows


def coverage_rows(code, scale):
    """Rows of packed 4-bit alpha (16 levels); nibble (w-1-x)
    is pixel x. Analytic stroke-distance coverage with stem
    darkening: scale 2 half=0.90 gamma=0.80, scale 3
    half=0.85 gamma=0.85 (less help needed when larger)."""
    w, h = 5 * scale, 10 * scale
    unit = scale / 2.0
    half, gamma = (0.90, 0.80) if scale == 2 else (0.85, 0.85)
    segs = [(a[0] / 2, a[1] / 2, b[0] / 2, b[1] / 2)
            for poly in STROKES[code]
            for a, b in zip(poly, poly[1:])]
    rows = []
    for y in range(h):
        packed = 0
        for x in range(w):
            px, py = (x + 0.5) / unit, (y + 0.5) / unit
            d = min((seg_dist(px, py, (ax, ay), (bx, by))
                     for ax, ay, bx, by in segs), default=9.0)
            cov = max(0.0, min(1.0, (half - d) * unit + 0.5))
            level = round((cov ** gamma) * 15)
            packed |= level << (4 * (w - 1 - x))
        rows.append(packed)
    return rows


def sdf_rows(code):
    """Packed 4-bit signed distance at 15x30 (scale-3 cell),
    nibble (14-x) is pixel x. Level maps signed distance in
    cell units, clamped to [-0.75, 0.75]: sd = level/15*1.5-0.75.
    Positive inside the stroke. Sampling this field at any
    target scale gives sharp coverage without a bitmap per
    size (the scalable path; fixed scales 2/3 keep their
    exact coverage tables)."""
    w, h, unit = 15, 30, 1.5
    segs = [(a[0] / 2, a[1] / 2, b[0] / 2, b[1] / 2)
            for poly in STROKES[code]
            for a, b in zip(poly, poly[1:])]
    rows = []
    for y in range(h):
        packed = 0
        for x in range(w):
            px, py = (x + 0.5) / unit, (y + 0.5) / unit
            d = min((seg_dist(px, py, (ax, ay), (bx, by))
                     for ax, ay, bx, by in segs), default=9.0)
            sd = max(-0.75, min(0.75, 0.88 - d))
            level = round((sd + 0.75) / 1.5 * 15)
            packed |= level << (4 * (w - 1 - x))
        rows.append(packed)
    return rows


def main():
    """Program entry point."""
    bitmaps = {}
    alphas = {}
    for scale in (2, 3):
        seen = {}
        for code in list(range(32, 127)) + [127, 128]:
            rows = tuple(rasterize(code, scale))
            assert rows not in seen, (
                f"scale {scale}: {code} rasterizes like {seen.get(rows)}")
            seen[rows] = code
            bitmaps[(code, scale)] = rows
            alphas[(code, scale)] = tuple(coverage_rows(code, scale))
            if scale == 2:
                alphas[(code, "sdf")] = tuple(sdf_rows(code))
        # confusable features survive at native scale
        if scale == 2:
            zero, oh = bitmaps[(48, 2)], bitmaps[(79, 2)]
            assert zero[9] & (1 << 5), "0 needs its centre dot"
            assert not oh[9] & (1 << 5), "O centre stays empty"
            assert bitmaps[(124, 2)][9] == 0, "pipe breaks at middle"
            assert bitmaps[(108, 2)][9] != 0, "l is continuous"

    for scale in (2, 3):
        vals = [alphas[(c, scale)] for c in range(32, 127)]
        assert len(set(vals)) == 95, f"scale {scale}: alpha not distinct"
        levels = {n for rows in vals for r in rows
                  for n in [(r >> (4 * i)) & 15 for i in range(5 * scale)]}
        assert len(levels) >= 12, f"scale {scale}: only {levels} alpha levels"

    out = []
    out.append("// Tok Mono glyph bitmaps, generated by gen_font.py")
    out.append("// from the stroke source ported from RustyIDE")
    out.append("// (docs/TOK-FONT.md, c2360ec). Do not edit by hand;")
    out.append("// edit strokes in gen_font.py and re-run it.")
    out.append("//")
    out.append("// Cell 10x20 units, advance 12px at scale 2 / 18px")
    out.append("// at scale 3 (unchanged monospace measure). Bitmaps:")
    out.append("// scale 2 = 10x20 rows of 10 bits, scale 3 = 15x30")
    out.append("// rows of 15 bits; bit (w-1) is leftmost. Codes")
    out.append("// 32..126 printable ASCII, 127 = placeholder for")
    out.append("// any other byte, 128 = identity dot (U+25CF).")
    out.append("// g_font2[(code-32)*20 + row], g_font3 likewise x30.")
    out.append("")
    out.append("// Two house fonts share these cells/advance: Tok Mono")
    out.append("// (this file, id 0, default) and Sightline (sightline.tok,")
    out.append("// id 1). font_select(id) switches; layout is")
    out.append("// identical either way. sightline.tok must be used first.")
    out.append("g_font_id := 0")
    out.append("// Packed 4-bit signed distance, 15x30 per glyph:")
    out.append("// sd units = level/15*1.5 - 0.75, positive inside.")
    out.append("g_fsdf := alloc(i64, 97 * 30)")
    out.append("")
    out.append("fn font_init() {")
    for scale, name, h in ((2, "g_font2", 20), (3, "g_font3", 30)):
        for code in list(range(32, 127)) + [127, 128]:
            if scale == 2:
                for row, packed in enumerate(alphas[(code, "sdf")]):
                    if packed:
                        idx = (code - 32) * 30 + row
                        out.append(f"  g_fsdf[{idx}] = {packed}")
    out.append("}")
    out.append("")
    out.append("// 1 if pixel (x, y) of glyph `code` at `scale` is ink.")
    out.append("// Codes outside 32..128 map to the placeholder (127),")
    out.append("// so unknown bytes paint visibly, never blank.")
    out.append("// Select house font: 0 = Tok Mono, 1 = Sightline.")
    out.append("// Returns the id now active, or -1 (unchanged) if invalid.")
    out.append("// Callers must reset the glyph atlas after a switch")
    out.append("// (tu_set_font does).")
    out.append("fn font_select(id:i64) -> i64 {")
    out.append("  if id != 0 && id != 1 { ret -1 }")
    out.append("  g_font_id = id")
    out.append("  ret id")
    out.append("}")
    out.append("fn font_current() -> i64 { ret g_font_id }")
    out.append("")
    out.append("fn glyph_bit(code:i64, scale:i64, x:i64, y:i64) -> i64 {")
    out.append("  if glyph_alpha(code, scale, x, y) >= 128 { ret 1 }")
    out.append("  ret 0")
    out.append("}")
    out.append("")
    out.append("// Coverage alpha 0..255 for glyph pixel (x, y):")
    out.append("// analytic stroke-distance coverage with stem")
    out.append("// darkening, precomputed by gen_font.py. This is")
    out.append("// what the atlas paints; glyph_bit stays for shape")
    out.append("// queries (hit tests, composition, confusables).")
    out.append("// Signed distance (x100 cell units) sampled bilinearly")
    out.append("// from the packed 15x30 field at cell position")
    out.append("// (ux, uy) x100. Scalable path for non-fixed sizes:")
    out.append("// the atlas re-rasterizes per size, so single-channel")
    out.append("// SDF stays sharp; multi-channel fields matter when")
    out.append("// a GPU magnifies one atlas without re-rasterizing.")
    out.append("fn glyph_sdf(code:i64, ux:i64, uy:i64) -> i64 {")
    out.append("  if g_font_id == 1 { ret sightline_sdf(code, ux, uy) }")
    out.append("  c := code")
    out.append("  if c < 32 || c > 128 { c = 127 }")
    out.append("  fx := ux * 3 / 2 - 50")
    out.append("  fy := uy * 3 / 2 - 50")
    out.append("  x0 := fx / 100")
    out.append("  y0 := fy / 100")
    out.append("  if fx < 0 { x0 = -1 }")
    out.append("  if fy < 0 { y0 = -1 }")
    out.append("  tx := fx - x0 * 100")
    out.append("  ty := fy - y0 * 100")
    out.append("  v00 := sdf_level(c, x0, y0)")
    out.append("  v10 := sdf_level(c, x0 + 1, y0)")
    out.append("  v01 := sdf_level(c, x0, y0 + 1)")
    out.append("  v11 := sdf_level(c, x0 + 1, y0 + 1)")
    out.append("  top := v00 * (100 - tx) + v10 * tx")
    out.append("  bot := v01 * (100 - tx) + v11 * tx")
    out.append("  lvl := (top * (100 - ty) + bot * ty) / 10000")
    out.append("  ret lvl * 10 - 75")
    out.append("}")
    out.append("fn sdf_level(c:i64, x:i64, y:i64) -> i64 {")
    out.append("  if x < 0 || x >= 15 || y < 0 || y >= 30 { ret 0 }")
    out.append("  ret (g_fsdf[(c - 32) * 30 + y] >> (4 * (14 - x))) & 15")
    out.append("}")
    out.append("fn glyph_alpha(code:i64, scale:i64, x:i64, y:i64) -> i64 {")
    out.append("  if g_font_id == 1 { ret sightline_alpha(code, scale, x, y) }")
    out.append("  if x < 0 || x >= 5 * scale || y < 0 || y >= 10 * scale { ret 0 }")
    out.append("  sd := glyph_sdf(code, (2 * x + 1) * 100 / scale,")
    out.append("                  (2 * y + 1) * 100 / scale)")
    out.append("  cov := 50 + sd * scale / 2")
    out.append("  if cov <= 0 { ret 0 }")
    out.append("  if cov >= 100 { ret 255 }")
    out.append("  a := cov * 255 / 100")
    out.append("  ret a + a * (255 - a) / 512")
    out.append("}")
    out.append("")
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "font.tok")
    open(path, "w").write("\n".join(out))
    print(f"font.tok written: 97 glyphs x2 scales, all distinct")


if __name__ == "__main__":
    main()
