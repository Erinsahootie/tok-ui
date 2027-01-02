#!/usr/bin/env python3
"""Generate round21-art.png for round21.tui (Round 21).

Stored 96x64 landscape RGBA PNG with an eXIf chunk
(bare TIFF, orientation 6) before IDAT. tok-ui honours
it like JPEG EXIF, so the image displays 64x96 portrait.
Stdlib zlib only, no binary asset to push.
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
        ridge = 46 - abs(x - 30) // 3
        if y >= ridge:
            c = lerp(INDIGO, VIOLET, (y - ridge) / max(H - ridge, 1))
        d2 = (x - 68) ** 2 + (y - 18) ** 2
        if d2 <= 81:
            c = lerp((0xFF, 0xFF, 0xFF), TURQ, d2 / 81)
        row += bytes((*c, 255))
    rows.append(bytes(row))

def chunk(kind, data):
    """Builds one PNG chunk with its CRC."""
    return (struct.pack(">I", len(data)) + kind + data
            + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF))

# little-endian TIFF, IFD0: Orientation (0x0112) = 6
tiff = b"II" + struct.pack("<HI", 42, 8)
tiff += struct.pack("<H", 1)
tiff += struct.pack("<HHI", 0x0112, 3, 1)
tiff += struct.pack("<H", 6) + b"\x00\x00"
tiff += struct.pack("<I", 0)

png = (b"\x89PNG\r\n\x1a\n"
       + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 6, 0, 0, 0))
       + chunk(b"eXIf", tiff)
       + chunk(b"IDAT", zlib.compress(b"".join(rows), 9))
       + chunk(b"IEND", b""))
out = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                   "round21-art.png")
with open(out, "wb") as f:
    f.write(png)
print("wrote", out, len(png),
      "bytes (stored 96x64, eXIf orientation 6 -> 64x96)")
