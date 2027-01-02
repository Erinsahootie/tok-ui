#!/usr/bin/env python3
"""Generate demo-image.ppm (P6, 96x64) for the tok-ui demo.

Programmatic so no binary asset needs pushing: build.sh runs
this before compiling demo.tui, and *.ppm is gitignored.
A Pluto-palette sunset: gradient sky, sun, mountains, ground.
"""
import os

W, H = 96, 64
px = bytearray(W * H * 3)

def put(x, y, rgb):
    """Writes a value to the output."""
    i = (y * W + x) * 3
    px[i:i + 3] = bytes(rgb)

def lerp(a, b, t):
    """Linearly interpolates between two values."""
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))

for y in range(H):
    for x in range(W):
        if y < 44:  # sky: deep purple to accent blue
            c = lerp((0x3B, 0x2E, 0x5E), (0x3E, 0x88, 0xFF), y / 44)
        else:  # ground
            c = lerp((0x2E, 0x4A, 0x38), (0x46, 0xA7, 0x58), (y - 44) / 20)
        put(x, y, c)
# sun
for y in range(H):
    for x in range(W):
        if (x - 68) ** 2 + (y - 18) ** 2 <= 81:
            put(x, y, (0xF2, 0xC1, 0x4E))
# mountains (two ridges)
for x in range(W):
    ridge = 40 - abs(x - 24) // 2
    for y in range(max(ridge, 18), 46):
        put(x, y, (0x38, 0x38, 0x38))
    ridge2 = 44 - abs(x - 74) // 3
    for y in range(max(ridge2, 26), 46):
        put(x, y, (0x2E, 0x2E, 0x2E))

out = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                   "demo-image.ppm")
with open(out, "wb") as f:
    f.write(b"P6\n%d %d\n255\n" % (W, H))
    f.write(px)
print("wrote", out)
