#!/usr/bin/env python3
"""Generate round26-*.png for round26.tui (Round 26).

The same Bright & Cool bars encoded three ways, 96x96
each: round26-srgb.png (sRGB chunk), round26-linear.png
(gAMA 1.0, stored linear-light values) and
round26-p3.png (Display P3 cHRM primaries + gAMA
0.4545, stored P3 values). After tok-ui's colour seam
converts all three to sRGB at decode, the three panels
in round26.tui should look the same. Pure stdlib.
"""
import os, struct, zlib

W = H = 96
BARS = [(0x8F, 0x00, 0xFF), (0x40, 0xE0, 0xD0),
        (0x03, 0x39, 0xF8), (0x4B, 0x00, 0x82),
        (0x3C, 0x40, 0xC6), (0xFF, 0xFF, 0xFF)]


def chunk(kind, data):
    """Builds one PNG chunk with its CRC."""
    return (struct.pack(">I", len(data)) + kind + data
            + struct.pack(">I",
                          zlib.crc32(kind + data) & 0xFFFFFFFF))


def srgb_decode(v):
    """Decodes an sRGB channel to linear."""
    v /= 255
    return v / 12.92 if v <= 0.04045 else (
        (v + 0.055) / 1.055) ** 2.4


def srgb_encode(lin):
    """Encodes a linear channel to sRGB."""
    lin = max(0.0, min(1.0, lin))
    v = 12.92 * lin if lin <= 0.0031308 else (
        1.055 * lin ** (1 / 2.4) - 0.055)
    return round(v * 255)


# linear sRGB -> XYZ -> linear Display P3 (D65 both)
SRGB_TO_XYZ = [[0.4124564, 0.3575761, 0.1804375],
               [0.2126729, 0.7151522, 0.0721750],
               [0.0193339, 0.1191920, 0.9503041]]
XYZ_TO_P3 = [[2.4934969, -0.9313836, -0.4027108],
             [-0.8294890, 1.7626641, 0.0236247],
             [0.0358458, -0.0761724, 0.9568845]]


def to_p3(rgb):
    """Converts a colour to Display P3."""
    lin = [srgb_decode(v) for v in rgb]
    xyz = [sum(SRGB_TO_XYZ[r][c] * lin[c]
               for c in range(3)) for r in range(3)]
    p3 = [sum(XYZ_TO_P3[r][c] * xyz[c]
              for c in range(3)) for r in range(3)]
    return tuple(srgb_encode(v) for v in p3)


def to_linear(rgb):
    """Converts a colour to linear RGB."""
    return tuple(round(srgb_decode(v) * 255) for v in rgb)


def png_bytes(extra, encode):
    """Builds the PNG file bytes."""
    rows = []
    for y in range(H):
        row = bytearray(b"\x00")
        for x in range(W):
            bar = BARS[min(len(BARS) - 1,
                           y * len(BARS) // H)]
            # a white diagonal stripe so panels read as
            # the same picture, not just stripes
            if abs(x - y) < 5:
                bar = (255, 255, 255)
            row += bytes((*encode(bar), 255))
        rows.append(bytes(row))
    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(
                ">IIBBBBB", W, H, 8, 6, 0, 0, 0))
            + extra
            + chunk(b"IDAT", zlib.compress(b"".join(rows)))
            + chunk(b"IEND", b""))


def chrm(white, r, g, b):
    """Builds a PNG chromaticity chunk."""
    vals = []
    for x, y in (white, r, g, b):
        vals += [round(x * 100000), round(y * 100000)]
    return chunk(b"cHRM", struct.pack(">8I", *vals))


def main():
    """Program entry point."""
    here = os.path.dirname(os.path.abspath(__file__))
    d65 = (0.3127, 0.3290)
    files = {
        "round26-srgb.png": png_bytes(
            chunk(b"gAMA", struct.pack(">I", 45455))
            + chrm(d65, (0.64, 0.33), (0.30, 0.60),
                   (0.15, 0.06))
            + chunk(b"sRGB", b"\x00"),
            lambda rgb: rgb),
        "round26-linear.png": png_bytes(
            chunk(b"gAMA", struct.pack(">I", 100000)),
            to_linear),
        "round26-p3.png": png_bytes(
            chunk(b"gAMA", struct.pack(">I", 45455))
            + chrm(d65, (0.680, 0.320), (0.265, 0.690),
                   (0.150, 0.060)),
            to_p3),
    }
    for name, data in files.items():
        open(os.path.join(here, name), "wb").write(data)
        print(f"wrote {name} ({len(data)} bytes)")


if __name__ == "__main__":
    main()
