#!/usr/bin/env python3
"""Generate round34-art.webp (96x96 animated WebP,
lossless VP8L frames) for round34.tui. Pure stdlib:
the Round 31 literal-only VP8L encoder generalised to
any size/pixels, wrapped in VP8X + ANIM + ANMF frame
chunks (4 frames x 250ms, loop forever, Bright &
Cool gradient with a moving pale sun; frame 2 is a
sub-rect alpha-blend patch, frame 3 disposes it).
tok-ui's pure-Tok decoder (Round 34) does the rest;
the file also opens in any browser."""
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


def pixel(x, y, frame):
    """Returns the pixel colour at a position."""
    t = (x / (W - 1) + y / (H - 1)) / 2
    c = lerp(VIOLET, BLUE, t * 2) if t < 0.5 \
        else lerp(BLUE, TURQ, (t - 0.5) * 2)
    ridge = 68 - abs(x - 34) // 3
    if y >= ridge:
        c = lerp(INDIGO, VIOLET,
                 (y - ridge) / max(H - ridge, 1))
    sx, sy = 24 + frame * 16, 24
    d2 = (x - sx) ** 2 + (y - sy) ** 2
    if d2 < 220:
        return (0xF4, 0xF4, 0xF8, 255)
    return c + (255,)


class BitWriter:
    def __init__(self):
        """Initialises the object."""
        self.bytes = bytearray()
        self.acc = 0
        self.nbits = 0

    def bits(self, value, n):
        """Writes bits to the encoder stream."""
        self.acc |= (value & ((1 << n) - 1)) << self.nbits
        self.nbits += n
        while self.nbits >= 8:
            self.bytes.append(self.acc & 0xFF)
            self.acc >>= 8
            self.nbits -= 8

    def code(self, value, n):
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
    """Returns the fixed Huffman literal code for a symbol."""
    bw.bits(0, 1)
    bw.bits(12 - 4, 4)
    for ln in (0, 2, 0, 0, 0, 0, 0, 0, 1, 0, 0, 2):
        bw.bits(ln, 3)
    bw.bits(1, 1)
    bw.bits(2, 3)
    bw.bits(entries - 2, 6)
    bw.code(0b10, 2)
    left = 255
    while left > 0:
        rep = min(left, 6)
        if rep < 3:
            rep = 3
        bw.code(0, 1)
        bw.bits(rep - 3, 2)
        left -= rep
    if alphabet > 256:
        bw.code(0b11, 2)
        bw.bits(alphabet - 256 - 11, 7)


def vp8l_stream(w, h, pixels):
    """pixels: row-major (r,g,b,a) tuples."""
    bw = BitWriter()
    bw.bits(w - 1, 14)
    bw.bits(h - 1, 14)
    bw.bits(1, 1)
    bw.bits(0, 3)
    bw.bits(0, 1)
    bw.bits(0, 1)
    bw.bits(0, 1)
    fixed_literal_code(bw, 280, 45)
    for _ in range(3):
        fixed_literal_code(bw, 256, 44)
    bw.bits(1, 1)
    bw.bits(0, 1)
    bw.bits(0, 1)
    bw.bits(0, 1)
    for r, g, b, a in pixels:
        for v in (g, r, b, a):
            bw.code(v, 8)
    return b"\x2f" + bw.finish()


def chunk(tag, payload):
    """Builds one PNG chunk with its CRC."""
    return tag + struct.pack("<I", len(payload)) + payload \
        + (b"\0" if len(payload) % 2 else b"")


def anim_webp(canvas_w, canvas_h, frames, bg=(0, 0, 0, 0),
              loop=0):
    """Builds an animated WebP file."""

    """frames: dicts x,y,w,h,dur,flags,pixels (or
    lossy=True for an honest-error fixture). flags:
    bit0 dispose-to-bg, bit1 no-blend. bg is (r,g,b,a);
    loop is plays (0 = forever)."""
    vp8x = bytes((0x12, 0, 0, 0)) \
        + (canvas_w - 1).to_bytes(3, "little") \
        + (canvas_h - 1).to_bytes(3, "little")
    anim = bytes((bg[2], bg[1], bg[0], bg[3])) \
        + struct.pack("<H", loop)
    body = b"WEBP" + chunk(b"VP8X", vp8x) \
        + chunk(b"ANIM", anim)
    for f in frames:
        hdr = (f["x"] // 2).to_bytes(3, "little") \
            + (f["y"] // 2).to_bytes(3, "little") \
            + (f["w"] - 1).to_bytes(3, "little") \
            + (f["h"] - 1).to_bytes(3, "little") \
            + f["dur"].to_bytes(3, "little") \
            + bytes((f.get("flags", 0),))
        if f.get("lossy"):
            sub = chunk(b"VP8 ", b"\x00" * 10)
        else:
            sub = chunk(b"VP8L", vp8l_stream(
                f["w"], f["h"], f["pixels"]))
        body += chunk(b"ANMF", hdr + sub)
    return b"RIFF" + struct.pack("<I", len(body)) + body


def encode():
    """Encodes the image data."""
    frames = []
    for fr in range(4):
        frames.append({
            "x": 0, "y": 0, "w": W, "h": H, "dur": 250,
            "flags": 2,
            "pixels": [pixel(x, y, fr)
                       for y in range(H) for x in range(W)],
        })
    return anim_webp(W, H, frames,
                     bg=(0x10, 0x10, 0x14, 255), loop=0)


def main():
    """Program entry point."""
    out = os.path.join(os.path.dirname(
        os.path.abspath(__file__)), "round34-art.webp")
    data = encode()
    with open(out, "wb") as f:
        f.write(data)
    print(f"wrote {out} ({len(data)} bytes)")


if __name__ == "__main__":
    main()
