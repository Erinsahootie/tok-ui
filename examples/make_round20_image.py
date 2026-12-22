#!/usr/bin/env python3
"""Generate round20-art.jpg for round20.tui (Round 20).

Reuses the Round 11 stdlib JPEG encoder (stored 96x64
landscape), then inserts an EXIF APP1 segment with
orientation 6 (rotate 90 CW) after SOI. tok-ui honours
it like a browser, so the image displays 64x96 portrait
with no orientation logic in the .tui source.
"""
import os, struct, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
subprocess.run([sys.executable,
                os.path.join(HERE, "make_round11_image.py")],
               check=True, capture_output=True)
data = open(os.path.join(HERE, "round11-art.jpg"), "rb").read()
assert data[:2] == b"\xff\xd8"

# little-endian TIFF, IFD0 with one entry:
# tag 0x0112 (Orientation), type SHORT, count 1, value 6
tiff = b"II" + struct.pack("<HI", 42, 8)
tiff += struct.pack("<H", 1)
tiff += struct.pack("<HHI", 0x0112, 3, 1)
tiff += struct.pack("<H", 6) + b"\x00\x00"
tiff += struct.pack("<I", 0)
pay = b"Exif\x00\x00" + tiff
seg = b"\xff\xe1" + struct.pack(">H", len(pay) + 2) + pay

out = os.path.join(HERE, "round20-art.jpg")
with open(out, "wb") as f:
    f.write(data[:2] + seg + data[2:])
print("wrote", out, os.path.getsize(out),
      "bytes (stored 96x64, EXIF orientation 6 -> 64x96)")
