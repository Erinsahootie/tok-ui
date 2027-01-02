#!/usr/bin/env python3
"""Generate round27-*.png for round27.tui (Round 27).

The same Bright & Cool bars three ways, 96x96 each:
round27-srgb.png (sRGB chunk), round27-p3icc.png
(Display P3 values + a matrix ICC profile in iCCP:
rXYZ/gXYZ/bXYZ columns, para sRGB TRCs) and
round27-linicc.png (linear-light values + an ICC
profile with identity curv TRCs and sRGB columns).
Round 27 applies the profiles at decode (colour kind
4), so all three panels should match. Pure stdlib;
the ICC builder here is also what tests/run_tests.py
mirrors for its profile fixtures.
"""
import os, struct, zlib

W = H = 96
BARS = [(0x8F, 0x00, 0xFF), (0x40, 0xE0, 0xD0),
        (0x03, 0x39, 0xF8), (0x4B, 0x00, 0x82),
        (0x3C, 0x40, 0xC6), (0xFF, 0xFF, 0xFF)]

# XYZ columns in the ICC PCS (D50-adapted)
SRGB_XYZ = [(0.4360053, 0.22246904, 0.01392995),
            (0.38507378, 0.71689515, 0.09710676),
            (0.14311476, 0.06063145, 0.7143447)]
P3_XYZ = [(0.51507496, 0.24117019, -0.00104865),
          (0.29193972, 0.69223553, 0.04188413),
          (0.15717916, 0.06658992, 0.78454592)]


def s15(v):
    """Encodes an s15Fixed16 value."""
    return struct.pack(">i", round(v * 65536))


def icc_profile(xyz_cols, trc, intent=0):
    """Matrix RGB ICC profile: desc/wtpt omitted (the
    decoder needs only the six matrix tags). trc is
    the shared TRC tag payload for r/g/b."""
    tags = []
    for name, col in zip((b"rXYZ", b"gXYZ", b"bXYZ"),
                         xyz_cols):
        tags.append((name, b"XYZ " + b"\0" * 4
                     + b"".join(s15(v) for v in col)))
    for name in (b"rTRC", b"gTRC", b"bTRC"):
        tags.append((name, trc))
    header = bytearray(128)
    header[4:8] = b"tok "
    header[8:12] = struct.pack(">I", 0x02100000)
    header[12:16] = b"mntr"
    header[16:20] = b"RGB "
    header[20:24] = b"XYZ "
    header[36:40] = b"acsp"
    header[64:68] = struct.pack(">I", intent)
    body = bytearray(struct.pack(">I", len(tags)))
    offset = 128 + 4 + len(tags) * 12
    payload = bytearray()
    for name, data in tags:
        body += name + struct.pack(">II", offset,
                                   len(data))
        payload += data
        offset += len(data)
        while offset % 4:
            payload += b"\0"
            offset += 1
    profile = bytes(header) + bytes(body) + bytes(payload)
    return (struct.pack(">I", len(profile))
            + profile[4:])


def para_srgb_trc():
    # IEC sRGB curve as parametric type 3:
    # Y=(aX+b)^g for X>=d else cX
    """Builds a parametric sRGB tone-response curve."""
    return (b"para" + b"\0" * 4 + struct.pack(">I", 3)
            + b"".join(s15(v) for v in
                       (2.4, 1 / 1.055, 0.055 / 1.055,
                        1 / 12.92, 0.04045)))


def curv_gamma_trc(gamma):
    """Builds a gamma tone-response curve."""
    return (b"curv" + b"\0" * 4 + struct.pack(">I", 1)
            + struct.pack(">H", round(gamma * 256)))


def curv_identity_trc():
    """Builds an identity tone-response curve."""
    return b"curv" + b"\0" * 4 + struct.pack(">I", 0)


def chunk(kind, data):
    """Builds one PNG chunk with its CRC."""
    return (struct.pack(">I", len(data)) + kind + data
            + struct.pack(">I",
                          zlib.crc32(kind + data)
                          & 0xFFFFFFFF))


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


def iccp(profile):
    """Builds a PNG ICC-profile chunk."""
    return chunk(b"iCCP", b"tok-icc\x00\x00"
                 + zlib.compress(profile))


def main():
    """Program entry point."""
    here = os.path.dirname(os.path.abspath(__file__))
    files = {
        "round27-srgb.png": png_bytes(
            chunk(b"sRGB", b"\x00"), lambda rgb: rgb),
        "round27-p3icc.png": png_bytes(
            iccp(icc_profile(P3_XYZ, para_srgb_trc())),
            to_p3),
        "round27-linicc.png": png_bytes(
            iccp(icc_profile(SRGB_XYZ,
                             curv_identity_trc(),
                             intent=1)),
            to_linear),
    }
    for name, data in files.items():
        open(os.path.join(here, name), "wb").write(data)
        print(f"wrote {name} ({len(data)} bytes)")


if __name__ == "__main__":
    main()
