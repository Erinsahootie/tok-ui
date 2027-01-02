#!/usr/bin/env python3
"""Generate round23-art.gif for round23.tui (Round 23).

96x96, 4 frames, 250ms each, NETSCAPE loop forever:
a Turquoise ball orbits an Indigo field inside a
Violet ring (Bright & Cool palette indices). Pure
stdlib GIF/LZW encoder -- no binary asset to push,
and the encoder doubles as a decoder cross-check.
"""
import os, struct

W = H = 96
# palette indices
BG, DEEP, VIOLET, TURQ, BLUE, WHITE, INDIGO = range(7)
PALETTE = [
    (0x23, 0x23, 0x2C),  # base grey
    (0x4B, 0x00, 0x82),  # Indigo depth
    (0x8F, 0x00, 0xFF),  # Violet
    (0x40, 0xE0, 0xD0),  # Turquoise
    (0x03, 0x39, 0xF8),  # Vibrant Blue
    (0xFF, 0xFF, 0xFF),
    (0x3C, 0x40, 0xC6),  # Vibrant Indigo
]
BALL = [(48, 22), (74, 48), (48, 74), (22, 48)]


def frame_indices(f):
    """Returns the frame indices for the animation."""
    bx, by = BALL[f]
    idx = []
    for y in range(H):
        for x in range(W):
            d2 = (x - 48) ** 2 + (y - 48) ** 2
            c = BG
            if d2 < 42 ** 2:
                c = DEEP
            if 38 ** 2 < d2 < 42 ** 2:
                c = VIOLET
            if (x - bx) ** 2 + (y - by) ** 2 < 11 ** 2:
                c = TURQ
            if (x - bx) ** 2 + (y - by) ** 2 < 4 ** 2:
                c = WHITE
            if d2 < 5 ** 2:
                c = INDIGO
            idx.append(c)
    return idx


def lzw_encode(indices, min_code):
    """LZW-encodes image data for a GIF."""
    clear, eoi = 1 << min_code, (1 << min_code) + 1
    bits = []

    def emit(code, size):
        """Emits encoded bytes to the output."""
        for i in range(size):
            bits.append((code >> i) & 1)

    table = {(i,): i for i in range(clear)}
    next_code, size = eoi + 1, min_code + 1
    emit(clear, size)
    buf = (indices[0],)
    for px in indices[1:]:
        cand = buf + (px,)
        if cand in table:
            buf = cand
            continue
        emit(table[buf], size)
        if next_code < 4096:
            table[cand] = next_code
            next_code += 1
            if next_code - 1 == (1 << size) and size < 12:
                size += 1
        else:
            emit(clear, size)
            table = {(i,): i for i in range(clear)}
            next_code, size = eoi + 1, min_code + 1
        buf = (px,)
    emit(table[buf], size)
    emit(eoi, size)
    data = bytearray()
    for i in range(0, len(bits), 8):
        b = 0
        for j, bit in enumerate(bits[i:i + 8]):
            b |= bit << j
        data.append(b)
    out = bytearray()
    for i in range(0, len(data), 255):
        chunk = data[i:i + 255]
        out.append(len(chunk))
        out += chunk
    out.append(0)
    return bytes(out)


def gif():
    """Builds the GIF file bytes."""
    pal = PALETTE + [(0, 0, 0)]
    out = bytearray(b"GIF89a")
    out += struct.pack("<HHBBB", W, H, 0x82, 0, 0)
    for r, g, b in pal:
        out += bytes((r, g, b))
    out += b"\x21\xff\x0bNETSCAPE2.0\x03\x01\x00\x00\x00"
    for f in range(4):
        out += b"\x21\xf9\x04\x04" + struct.pack("<H", 25) \
            + b"\x00\x00"
        out += b"\x2c" + struct.pack("<HHHHB", 0, 0, W, H, 0)
        out.append(3)
        out += lzw_encode(frame_indices(f), 3)
    out.append(0x3B)
    return bytes(out)


if __name__ == "__main__":
    out = os.path.join(os.path.dirname(
        os.path.abspath(__file__)), "round23-art.gif")
    data = gif()
    with open(out, "wb") as fh:
        fh.write(data)
    print("wrote", out, len(data),
          "bytes (96x96, 4 frames, loop forever)")
