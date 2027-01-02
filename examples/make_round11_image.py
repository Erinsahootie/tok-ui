#!/usr/bin/env python3
"""Generate round11-art.jpg (96x64 baseline JPEG, 4:2:0)
for round11.tui. Programmatic so no binary asset needs
pushing: run this before compiling round11.tui, the same
pattern as make_round5_image.py for the PNG demo.

Stdlib only: a small baseline encoder (float FDCT, simple
quant tables, fixed-length canonical Huffman codes declared
in DHT -- valid JPEG, just not optimally compressed).
tok-ui's own pure-Tok JPEG decoder does the rest. The art
is Bright & Cool: Violet #8F00FF through Vibrant Blue
#0339F8 to Turquoise #40E0D0, Indigo ridge, pale sun.
"""
import math, os, struct

W, H = 96, 64
VIOLET = (0x8F, 0x00, 0xFF)
BLUE = (0x03, 0x39, 0xF8)
TURQ = (0x40, 0xE0, 0xD0)
INDIGO = (0x4B, 0x00, 0x82)
ZIG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5,
       12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14,
       21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15,
       23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46,
       53, 60, 61, 54, 47, 55, 62, 63]
# quant steps grow with frequency; chroma coarser than luma
QL = [6 + (i % 8 + i // 8) * 3 for i in range(64)]
QC = [10 + (i % 8 + i // 8) * 5 for i in range(64)]

def lerp(a, b, t):
    """Linearly interpolates between two values."""
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))

def pixel(x, y):
    """Returns the pixel colour at a position."""
    t = (x / (W - 1) + y / (H - 1)) / 2
    c = lerp(VIOLET, BLUE, t * 2) if t < 0.5 \
        else lerp(BLUE, TURQ, (t - 0.5) * 2)
    ridge = 46 - abs(x - 30) // 3
    if y >= ridge:
        c = lerp(INDIGO, VIOLET, (y - ridge) / max(H - ridge, 1))
    d2 = (x - 68) ** 2 + (y - 18) ** 2
    if d2 <= 81:
        c = lerp((0xFF, 0xFF, 0xFF), TURQ, d2 / 81)
    return c

def to_ycbcr(r, g, b):
    """Converts RGB to YCbCr."""
    return (0.299 * r + 0.587 * g + 0.114 * b,
            -0.168736 * r - 0.331264 * g + 0.5 * b + 128,
            0.5 * r - 0.418688 * g - 0.081312 * b + 128)

# planes: Y full res, Cb/Cr box-downsampled 2x2 (4:2:0)
Y = [[0.0] * W for _ in range(H)]
CB = [[0.0] * (W // 2) for _ in range(H // 2)]
CR = [[0.0] * (W // 2) for _ in range(H // 2)]
for y in range(H):
    for x in range(W):
        yy, cb, cr = to_ycbcr(*pixel(x, y))
        Y[y][x] = yy
        CB[y // 2][x // 2] += cb / 4
        CR[y // 2][x // 2] += cr / 4

COS = [[math.cos((2 * x + 1) * u * math.pi / 16)
        for x in range(8)] for u in range(8)]
CU = [1 / math.sqrt(2)] + [1.0] * 7

def fdct_quant(block, q):
    """Runs the forward DCT and quantisation for a block."""
    out = [0] * 64
    for v in range(8):
        for u in range(8):
            acc = 0.0
            for yy in range(8):
                for xx in range(8):
                    acc += (block[yy][xx] - 128) * COS[u][xx] \
                        * COS[v][yy]
            out[v * 8 + u] = round(
                acc * CU[u] * CU[v] / 4 / q[v * 8 + u])
    return out

def get_block(plane, bx, by):
    """Extracts one 8x8 block from the image."""
    return [[plane[by * 8 + y][bx * 8 + x]
             for x in range(8)] for y in range(8)]

# fixed-length canonical Huffman: DC cats 0..11 at 4 bits,
# every AC run/size symbol (162) at 8 bits
DC_SYMS = list(range(12))
AC_SYMS = [0x00, 0xF0] + [(r << 4) | s for r in range(16)
                          for s in range(1, 11)]
DC_CODE = {s: (i, 4) for i, s in enumerate(DC_SYMS)}
AC_CODE = {s: (i, 8) for i, s in enumerate(AC_SYMS)}

class Bits:
    def __init__(self):
        """Initialises the object."""
        self.buf = bytearray()
        self.acc = 0
        self.n = 0
    def put(self, code, length):
        """Writes a value to the output."""
        self.acc = (self.acc << length) | code
        self.n += length
        while self.n >= 8:
            self.n -= 8
            b = (self.acc >> self.n) & 0xFF
            self.buf.append(b)
            if b == 0xFF:
                self.buf.append(0)
        self.acc &= (1 << self.n) - 1
    def finish(self):
        """Finishes encoding and returns the bytes."""
        if self.n:
            self.put((1 << (8 - self.n)) - 1, 8 - self.n)
        return bytes(self.buf)

def category(v):
    """Returns the JPEG magnitude category of a value."""
    n = 0
    while v:
        n += 1
        v >>= 1
    return n

def encode_block(bits, coef, pred):
    """Huffman-encodes one DCT block."""
    diff = coef[0] - pred
    cat = category(abs(diff))
    bits.put(*DC_CODE[cat])
    if cat:
        v = diff if diff >= 0 else diff + (1 << cat) - 1
        bits.put(v, cat)
    run = 0
    for k in range(1, 64):
        v = coef[ZIG[k]]
        if v == 0:
            run += 1
            continue
        while run > 15:
            bits.put(*AC_CODE[0xF0])
            run -= 16
        cat = category(abs(v))
        bits.put(*AC_CODE[(run << 4) | cat])
        bits.put(v if v >= 0 else v + (1 << cat) - 1, cat)
        run = 0
    if run:
        bits.put(*AC_CODE[0x00])
    return coef[0]

def seg(marker, payload):
    """Builds one JPEG segment."""
    return b"\xFF" + bytes([marker]) + \
        struct.pack(">H", len(payload) + 2) + payload

def dht(tc_th, counts, syms):
    """Builds a JPEG Huffman table segment."""
    return seg(0xC4, bytes([tc_th]) + bytes(counts) + bytes(syms))

jpg = bytearray(b"\xFF\xD8")
jpg += seg(0xE0, b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00")
jpg += seg(0xDB, bytes([0]) + bytes(QL[ZIG[i]] for i in range(64)))
jpg += seg(0xDB, bytes([1]) + bytes(QC[ZIG[i]] for i in range(64)))
jpg += seg(0xC0, struct.pack(">BHHB", 8, H, W, 3)
           + bytes([1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]))
dc_counts = [0, 0, 0, 12] + [0] * 12
ac_counts = [0] * 7 + [162] + [0] * 8
jpg += dht(0x00, dc_counts, DC_SYMS)
jpg += dht(0x10, ac_counts, AC_SYMS)
jpg += dht(0x01, dc_counts, DC_SYMS)
jpg += dht(0x11, ac_counts, AC_SYMS)
jpg += seg(0xDA, bytes([3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]))
bits = Bits()
pred = [0, 0, 0]
for my in range(H // 16):
    for mx in range(W // 16):
        for by in range(2):
            for bx in range(2):
                coef = fdct_quant(
                    get_block(Y, mx * 2 + bx, my * 2 + by), QL)
                pred[0] = encode_block(bits, coef, pred[0])
        for ci, plane in ((1, CB), (2, CR)):
            coef = fdct_quant(get_block(plane, mx, my), QC)
            pred[ci] = encode_block(bits, coef, pred[ci])
jpg += bits.finish()
jpg += b"\xFF\xD9"
out = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                   "round11-art.jpg")
with open(out, "wb") as f:
    f.write(jpg)
print("wrote", out, len(jpg), "bytes")
