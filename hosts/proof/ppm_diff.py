#!/usr/bin/env python3
"""Compare two binary PPM (P6) images pixel by pixel.

Used by proof-linux-hd4600.sh to compare the wgpu
painter's output with the CPU reference painter's output
for the same draw list, replacing an eyeball-only check
with numbers: dimensions, pixels differing by more than
the AA tolerance, worst channel difference, and mean
absolute difference. Edge anti-aliasing may differ by
about 1 per channel between the integer CPU arithmetic
and the GPU SDF coverage (docs/wgpu-painter.md), so the
default tolerance is 1 and the default budget is 1% of
pixels beyond it; geometry or colour errors exceed both
by a wide margin.

Usage: ppm_diff.py A.ppm B.ppm [--tol N] [--budget-pct P]
Exit 0 within budget, 1 outside it, 2 on unreadable input.
Prints one plain verdict line either way.
"""
import sys


def read_ppm(path):
    """Reads a PPM image."""
    data = open(path, "rb").read()
    parts = data.split(None, 4)
    if len(parts) < 4 or parts[0] != b"P6":
        raise ValueError(f"{path}: not a binary P6 PPM")
    # split(None, 4) on the header can swallow pixel bytes
    # that look like whitespace; re-scan token by token.
    idx, tokens = 0, []
    while len(tokens) < 4:
        while idx < len(data) and data[idx:idx + 1].isspace():
            idx += 1
        if data[idx:idx + 1] == b"#":
            while idx < len(data) and data[idx:idx + 1] != b"\n":
                idx += 1
            continue
        start = idx
        while idx < len(data) and not data[idx:idx + 1].isspace():
            idx += 1
        tokens.append(data[start:idx])
    idx += 1  # single whitespace byte after maxval
    if tokens[0] != b"P6":
        raise ValueError(f"{path}: not a binary P6 PPM")
    w, h, maxval = int(tokens[1]), int(tokens[2]), int(tokens[3])
    if maxval != 255:
        raise ValueError(f"{path}: maxval {maxval}, expected 255")
    pixels = data[idx:idx + w * h * 3]
    if len(pixels) != w * h * 3:
        raise ValueError(
            f"{path}: truncated ({len(pixels)} of {w * h * 3} bytes)")
    return w, h, pixels


def main(argv):
    """Program entry point."""
    args = [a for a in argv[1:] if not a.startswith("--")]
    tol, budget = 1, 1.0
    for a in argv[1:]:
        if a.startswith("--tol="):
            tol = int(a.split("=", 1)[1])
        elif a.startswith("--budget-pct="):
            budget = float(a.split("=", 1)[1])
    if len(args) != 2:
        print("usage: ppm_diff.py A.ppm B.ppm "
              "[--tol=N] [--budget-pct=P]")
        return 2
    try:
        wa, ha, pa = read_ppm(args[0])
        wb, hb, pb = read_ppm(args[1])
    except (OSError, ValueError) as e:
        print(f"PPM-DIFF FAIL: {e}")
        return 2
    if (wa, ha) != (wb, hb):
        print(f"PPM-DIFF FAIL: dimensions differ "
              f"{wa}x{ha} vs {wb}x{hb}")
        return 1
    total = wa * ha
    beyond = 0
    worst = 0
    abs_sum = 0
    for i in range(0, total * 3, 3):
        d = max(abs(pa[i] - pb[i]), abs(pa[i + 1] - pb[i + 1]),
                abs(pa[i + 2] - pb[i + 2]))
        abs_sum += (abs(pa[i] - pb[i]) + abs(pa[i + 1] - pb[i + 1])
                    + abs(pa[i + 2] - pb[i + 2]))
        if d > worst:
            worst = d
        if d > tol:
            beyond += 1
    pct = 100.0 * beyond / total if total else 0.0
    mean = abs_sum / (total * 3) if total else 0.0
    ok = pct <= budget
    print(f"PPM-DIFF {'PASS' if ok else 'FAIL'}: {wa}x{ha} "
          f"tol={tol} beyond={beyond}/{total} ({pct:.3f}%, "
          f"budget {budget}%) worst-channel={worst} "
          f"mean-abs={mean:.4f}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
