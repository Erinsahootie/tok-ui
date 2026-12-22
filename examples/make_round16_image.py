#!/usr/bin/env python3
"""Generate round16-art.jpg (96x64 progressive JPEG,
4:2:0) for round16.tui. The art is Bright & Cool
(Violet #8F00FF through Vibrant Blue #0339F8 to
Turquoise #40E0D0, Indigo ridge, pale sun), encoded
once with libjpeg progressive scans and embedded here
as base64 so generation is stdlib-only and no binary
asset needs pushing (same pattern as the test
fixtures). tok-ui's pure-Tok progressive decoder
(Round 16) does the rest."""
import base64, os

ART_B64 = (
    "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"
)

out = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                   "round16-art.jpg")
with open(out, "wb") as f:
    f.write(base64.b64decode(ART_B64))
print("wrote", out, os.path.getsize(out), "bytes")
