#!/usr/bin/env python3
"""Generate round31-art.webp (96x96 WebP lossless VP8L)
for round31.tui. Pure stdlib: a small literal-only
VP8L encoder (no transforms, no colour cache, one
prefix-code group, fixed 8-bit canonical codes for
every literal channel, simple distance code) -- valid
VP8L, just not optimally compressed. tok-ui's own
pure-Tok VP8L decoder (Round 31) does the rest; the
encoder doubles as an independent cross-check, and
the file also opens in any browser. Art is Bright &
Cool: Violet #8F00FF through Vibrant Blue #0339F8 to
Turquoise #40E0D0, Indigo ridge, pale sun, alpha
falling off outside the sun disc.
"""
import os, struct

W = H = 96
VIOLET = (0x8F, 0x00, 0xFF)
BLUE = (0x03, 0x39, 0xF8)
TURQ = (0x40, 0xE0, 0xD0)
INDIGO = (0x4B, 0x00, 0x82)


def lerp(a, b, t):
    """Linearly interpolates between two values."""
    return tuple(round(a[i] + (b[i] - a[i]) * t)
                 for i in range(3))


def pixel(x, y):
    """Returns the pixel colour at a position."""
    t = (x / (W - 1) + y / (H - 1)) / 2
    c = lerp(VIOLET, BLUE, t * 2) if t < 0.5 \
        else lerp(BLUE, TURQ, (t - 0.5) * 2)
    ridge = 68 - abs(x - 34) // 3
    if y >= ridge:
        c = lerp(INDIGO, VIOLET,
                 (y - ridge) / max(H - ridge, 1))
    d2 = (x - 68) ** 2 + (y - 24) ** 2
    a = 255
    if d2 < 220:
        c = (0xF4, 0xF4, 0xF8)
    elif d2 > 2600:
        a = 210
    return c + (a,)


class BitWriter:
    def __init__(self):
        """Initialises the object."""
        self.bytes = bytearray()
        self.acc = 0
        self.nbits = 0

    def bits(self, value, n):
        # LSB-first, as ReadBits expects
        """Writes bits to the encoder stream."""
        self.acc |= (value & ((1 << n) - 1)) << self.nbits
        self.nbits += n
        while self.nbits >= 8:
            self.bytes.append(self.acc & 0xFF)
            self.acc >>= 8
            self.nbits -= 8

    def code(self, value, n):
        # canonical Huffman code: bits MSB-first into
        # the LSB-first stream
        """Writes a Huffman code to the encoder stream."""
        for i in range(n - 1, -1, -1):
            self.bits((value >> i) & 1, 1)

    def finish(self):
        """Finishes encoding and returns the bytes."""
        if self.nbits:
            self.bytes.append(self.acc & 0xFF)
            self.acc = 0
            self.nbits = 0
        return bytes(self.bytes)


def fixed_literal_code(bw, alphabet, entries):
    """Normal prefix code: symbols 0..255 all length 8,
    the rest length 0, coded with a code-length code
    over {8, 16, 18} (lengths 2/1/2). `entries` is the
    number of code-length entries the sequence below
    emits (first length, repeat-16s, optional zero
    repeat) -- the max-symbol field counts entries."""
    bw.bits(0, 1)                 # normal code
    bw.bits(12 - 4, 4)            # num_code_lengths = 12
    # CL lengths in kCodeLengthCodeOrder positions:
    # 17,18,0,1,2,3,4,5,16,6,7,8 -> only 18,16,8 set
    for ln in (0, 2, 0, 0, 0, 0, 0, 0, 1, 0, 0, 2):
        bw.bits(ln, 3)
    bw.bits(1, 1)                 # max-symbol present
    bw.bits(2, 3)                 # length_nbits = 6
    bw.bits(entries - 2, 6)
    # canonical CL codes: 16 -> 0 (1 bit), 8 -> 10,
    # 18 -> 11 (2 bits)
    bw.code(0b10, 2)              # first length: 8
    left = 255
    while left > 0:
        rep = min(left, 6)
        if rep < 3:               # repeat-16 needs 3..6;
            rep = 3               # overshoot is clipped
        bw.code(0, 1)             # repeat previous (16)
        bw.bits(rep - 3, 2)
        left -= rep
    if alphabet > 256:
        bw.code(0b11, 2)          # zero repeat (18)
        bw.bits(alphabet - 256 - 11, 7)


def encode():
    """Encodes the image data."""
    bw = BitWriter()
    bw.bits(W - 1, 14)
    bw.bits(H - 1, 14)
    bw.bits(1, 1)                 # alpha used
    bw.bits(0, 3)                 # version
    bw.bits(0, 1)                 # no transforms
    bw.bits(0, 1)                 # no colour cache
    bw.bits(0, 1)                 # one prefix-code group
    # green (280: 256 literals + 24 length codes),
    # red, blue, alpha, distance (simple, symbol 0)
    # entries: 1 + 43 repeat-16 (255 = 42*6 + 3) [+ 1
    # zero repeat for green]
    fixed_literal_code(bw, 280, 45)
    for _ in range(3):
        fixed_literal_code(bw, 256, 44)
    bw.bits(1, 1)                 # simple code
    bw.bits(0, 1)                 # one symbol
    bw.bits(0, 1)                 # 1-bit symbol
    bw.bits(0, 1)                 # symbol 0
    for y in range(H):
        for x in range(W):
            r, g, b, a = pixel(x, y)
            for v in (g, r, b, a):
                bw.code(v, 8)
    stream = b"\x2f" + bw.finish()
    chunk = b"VP8L" + struct.pack("<I", len(stream)) \
        + stream + (b"\0" if len(stream) % 2 else b"")
    riff = b"RIFF" + struct.pack("<I", 4 + len(chunk)) \
        + b"WEBP" + chunk
    return riff


def main():
    """Program entry point."""
    out = os.path.join(os.path.dirname(
        os.path.abspath(__file__)), "round31-art.webp")
    data = encode()
    with open(out, "wb") as f:
        f.write(data)
    print(f"wrote {out} ({len(data)} bytes)")


if __name__ == "__main__":
    main()
