#!/usr/bin/env python3
"""Generate round25-art.png for round25.tui (Round 25).

96x96 APNG, 4 frames x 250ms, loop forever: a Turquoise
ball orbits an Indigo field inside a Violet ring (Bright
& Cool), with a semi-transparent Turquoise trail the
previous frame leaves behind -- frame 0 rides IDAT
(fcTL before IDAT), frames 1-3 ride split fdAT chunks,
blend OVER for the trail. Pure stdlib
PNG/APNG encoder -- no binary asset to push, and the
encoder doubles as a decoder cross-check.
"""
import os, struct, zlib

W = H = 96
BALL = [(48, 22), (74, 48), (48, 74), (22, 48)]


def chunk(kind, data):
    """Builds one PNG chunk with its CRC."""
    return (struct.pack(">I", len(data)) + kind + data
            + struct.pack(">I",
                          zlib.crc32(kind + data) & 0xFFFFFFFF))


def frame_rgba(f):
    """Returns one animation frame as RGBA pixels."""
    bx, by = BALL[f]
    px, py = BALL[f - 1]
    rows = []
    for y in range(H):
        row = bytearray(b"\x00")
        for x in range(W):
            d2 = (x - 48) ** 2 + (y - 48) ** 2
            r, g, b, a = 0x23, 0x23, 0x2C, 255
            if d2 < 42 ** 2:
                r, g, b = 0x4B, 0x00, 0x82
            if 38 ** 2 < d2 < 42 ** 2:
                r, g, b = 0x8F, 0x00, 0xFF
            if (x - px) ** 2 + (y - py) ** 2 < 8 ** 2:
                # translucent trail over the field
                r, g, b, a = 0x40, 0xE0, 0xD0, 110
            if (x - bx) ** 2 + (y - by) ** 2 < 11 ** 2:
                r, g, b, a = 0x40, 0xE0, 0xD0, 255
            if (x - bx) ** 2 + (y - by) ** 2 < 4 ** 2:
                r, g, b, a = 0xFF, 0xFF, 0xFF, 255
            if d2 < 5 ** 2:
                r, g, b, a = 0x3C, 0x40, 0xC6, 255
            row += bytes((r, g, b, a))
        rows.append(bytes(row))
    return b"".join(rows)


def fctl(seq, dispose, blend):
    """Builds an APNG frame-control chunk."""
    return chunk(b"fcTL", struct.pack(
        ">IIIIIHHBB", seq, W, H, 0, 0, 25, 100,
        dispose, blend))


def main():
    """Program entry point."""
    out = bytearray(b"\x89PNG\r\n\x1a\n")
    out += chunk(b"IHDR", struct.pack(
        ">IIBBBBB", W, H, 8, 6, 0, 0, 0))
    out += chunk(b"acTL", struct.pack(">II", 4, 0))
    seq = 0
    for f in range(4):
        # frame 0 SOURCE (paints the field), later frames
        # OVER so the translucent trail blends; dispose
        # BACKGROUND would clear the whole canvas here,
        # so dispose is NONE and each frame repaints all
        out += fctl(seq, 0, 0 if f == 0 else 1)
        seq += 1
        comp = zlib.compress(frame_rgba(f), 6)
        if f == 0:
            out += chunk(b"IDAT", comp)
        else:
            half = len(comp) // 2
            out += chunk(b"fdAT",
                         struct.pack(">I", seq) + comp[:half])
            seq += 1
            out += chunk(b"fdAT",
                         struct.pack(">I", seq) + comp[half:])
            seq += 1
    out += chunk(b"IEND", b"")
    path = os.path.join(os.path.dirname(
        os.path.abspath(__file__)), "round25-art.png")
    open(path, "wb").write(bytes(out))
    print(f"wrote {path} ({len(out)} bytes, APNG 4 frames)")


if __name__ == "__main__":
    main()
