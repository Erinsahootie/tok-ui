# SIGHTLINE font design notes

Licence: GPL-3.0-or-later.

SIGHTLINE is designed for human readability and machine
interpretation of screenshots. Small UI text, similar glyphs,
cramped spacing, and low contrast make both human and machine
reading error-prone. SIGHTLINE is designed to mitigate those
failure modes.

## Design requirements
1. Every confusable pair is shape-distinct, not solely
   size-distinct: 0 (slashed, narrow) versus O (wide, round);
   1 (flag and base) versus l (curved foot) versus I (full
   serifs) versus | (plain, shorter bar); rn does not merge
   into m (r has a shoulder notch and the m arches are
   separated); cl versus d; vv versus w; 5 versus S; 8 versus
   B; 2 versus Z; and 6/9 have rotationally distinct tails.
2. Large x-height (approximately 74% of cap height), so
   lowercase remains legible after downscaling and JPEG
   compression artefacts in screenshots.
3. Open apertures: the apertures of c, e, s, and a remain
   wide, and counters are large.
4. Punctuation is oversized and positioned distinctly: . , : ; ' " are
   enlarged; comma has a tail, period is square — distinguishable at 10px.
5. Generous advance width + sidebearings: letters never touch, so OCR
   segmentation and human word-shape both work at small sizes.
6. Uniform stroke weight, with no thin strokes that may
   disappear under compression.
7. Descenders (g j p q y) are short and clearly below baseline; g is
   double-storey so it cannot be read as 9 or q.
8. Brackets, parentheses, and braces are tall and mutually
   distinct in shape.

The font is monospace, so code, terminals, logs, and tables
remain aligned and a screenshot of a log can be parsed
column-wise by a model.

## Version 1.1 correction
The initial TTF (SHA prefix 0ea42f34) contained a defect:
`build.py`'s `join()` dropped single-point end parts, so f had
no stem, n/m/h had no right legs, and 2 had no diagonal or
base and resembled ?. The defect was identified by
re-rendering the specimen before installation. `join()` now
drops only an exactly repeated first point. Version 1.1
SHA-256:
17b7ff7299e9d7027528d20bd400c93f97d7b468e4cf6fa6e8dba6d41d4afd46.
Use version 1.1; do not use the initial artefact.
