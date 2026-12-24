# SIGHTLINE — a font for humans and AI reading screenshots

Licence: GPL-3.0-or-later (Erin confirmed 2026-12-24).

Joel asked (2026-12-16): design a font for AI + human readability.
Think about how his screenshots look when he sends them — is the text
always easily readable? Honest answer: no. Small UI text, similar glyphs,
cramped spacing, and low contrast make both human and machine reading
error-prone. SIGHTLINE is designed against those failure modes.

## Design rules
1. Every confusable pair is shape-distinct, not just size-distinct:
   0 (slashed, narrow) vs O (wide, round); 1 (flag+base) vs l (curved foot)
   vs I (full serifs) vs | (plain bar, shorter); rn never merges into m
   (r has a shoulder notch, m arches are separated); cl vs d; vv vs w;
   5 vs S; 8 vs B; 2 vs Z; 6/9 rotationally distinct tails.
2. Large x-height (~74% of cap height) so lowercase survives downscaling
   and JPEG mush in screenshots.
3. Open apertures: c, e, s, a apertures stay wide open; counters big.
4. Punctuation is oversized and positioned distinctly: . , : ; ' " are
   chunky; comma has a tail, period is square — distinguishable at 10px.
5. Generous advance width + sidebearings: letters never touch, so OCR
   segmentation and human word-shape both work at small sizes.
6. Uniform stroke weight, no thin strokes to vanish under compression.
7. Descenders (g j p q y) are short and clearly below baseline; g is
   double-storey so it can't read as 9 or q.
8. Brackets/parens/braces are tall and mutually distinct shapes.

Monospace, so code, terminals, logs, and tables align — and so a
screenshot of a log is parseable column-wise by a model.

## 1.1 fix (2026-12-16 late)
The first shipped TTF (sha 0ea42f34…) was broken despite the claim it
had been fixed: build.py's join() dropped single-point end parts, so
f had no stem, n/m/h had no right legs, and 2 had no diagonal/base
(it read as ?). Caught by re-rendering the specimen before install.
join() now drops only an exactly-repeated first point. 1.1 sha256
17b7ff7299e9d7027528d20bd400c93f97d7b468e4cf6fa6e8dba6d41d4afd46.
Install this one, not the first download.
