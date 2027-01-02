#!/usr/bin/env python3
"""Generate round5-art.png (RGBA PNG, 96x64) for round5.tui.

Programmatic so no binary asset needs pushing (*.png is
gitignored): run this before compiling round5.tui, the
same pattern as make_demo_image.py for the demo. The art
is Bright & Cool -- Violet #8F00FF through Vibrant Blue
#0339F8 to Turquoise #40E0D0, a pale sun disc, and a soft
alpha fade at the corners so bilinear premultiplication
is visible against the surface. Encoded with stdlib zlib
(filter 0 rows); tok-ui's own PNG decoder does the rest.
"""
import os, struct, zlib

W, H = 96, 64
VIOLET = (0x8F, 0x00, 0xFF)
BLUE = (0x03, 0x39, 0xF8)
TURQ = (0x40, 0xE0, 0xD0)
INDIGO = (0x4B, 0x00, 0x82)

def lerp(a, b, t):
    """Linearly interpolates between two values."""
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))

rows = []
for y in range(H):
    row = bytearray(b"\x00")
    for x in range(W):
        t = (x / (W - 1) + y / (H - 1)) / 2
        c = lerp(VIOLET, BLUE, t * 2) if t < 0.5 \
            else lerp(BLUE, TURQ, (t - 0.5) * 2)
        # ridge silhouette in deep indigo along the bottom
        ridge = 46 - abs(x - 30) // 3
        if y >= ridge:
            c = lerp(INDIGO, VIOLET, (y - ridge) / max(H - ridge, 1))
        # sun disc, pale turquoise-white
        d2 = (x - 68) ** 2 + (y - 18) ** 2
        if d2 <= 81:
            c = lerp((0xFF, 0xFF, 0xFF), TURQ, d2 / 81)
        # soft alpha fade into the corners
        edge = min(x, y, W - 1 - x, H - 1 - y)
        a = 255 if edge >= 6 else 90 + edge * 27
        row += bytes((*c, a))
    rows.append(bytes(row))

def chunk(kind, data):
    """Builds one PNG chunk with its CRC."""
    return (struct.pack(">I", len(data)) + kind + data
            + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF))

png = (b"\x89PNG\r\n\x1a\n"
       + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 6, 0, 0, 0))
       + chunk(b"IDAT", zlib.compress(b"".join(rows), 9))
       + chunk(b"IEND", b""))
out = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                   "round5-art.png")
with open(out, "wb") as f:
    f.write(png)
print("wrote", out, len(png), "bytes")
