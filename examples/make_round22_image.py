#!/usr/bin/env python3
"""Generate round22-art.png for round22.tui (Round 22).

192x192 fine detail (1px checker + rings + stripes over
a Bright & Cool gradient) so a 48x48 thumbnail shows
the difference: bilinear area-averages the footprint
(smooth), nearest point-samples (aliasing moire).
Stdlib zlib only, no binary asset to push.
"""
import os, struct, zlib

W = H = 192
VIOLET = (0x8F, 0x00, 0xFF)
BLUE = (0x03, 0x39, 0xF8)
TURQ = (0x40, 0xE0, 0xD0)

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
        # fine detail that aliases under point sampling
        if (x + y) % 2 == 0:
            c = tuple(v // 2 for v in c)
        d = abs((x - 96) ** 2 + (y - 96) ** 2 - 3600)
        if d < 300:
            c = (0xFF, 0xFF, 0xFF)
        if x % 16 == 0 or y % 16 == 0:
            c = tuple(min(255, v + 90) for v in c)
        row += bytes((*c, 255))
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
                   "round22-art.png")
with open(out, "wb") as f:
    f.write(png)
print("wrote", out, len(png), "bytes (192x192 fine detail)")
