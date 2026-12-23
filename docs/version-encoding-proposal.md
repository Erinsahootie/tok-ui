# Packed version encoding — proposal (0.99.7)

Status: **proposal only, no breaking change shipped.
Ceiling reached at 0.99.99 (packed 9999,
2026-12-23): there is no representable next
0.99.x, so this decision now gates any further
release.**
`tu_version_packed()` / `tokui_version()` still return
the legacy value, `VERSION` is still the source of
truth, and 0.99.x patches continue until Erin decides
1.0 deliberately. Helper: `runtime/shell/version-compat.js`.

## The problem

Legacy encoding: `major*10000 + minor*100 + patch`.
Minor and patch get two decimal digits each, so the
encoding cannot represent a minor or patch past 99:

- `0.99.8` → `9908` (fine)
- `0.100.0` → `10000`, which is exactly `1.0.0`
- `1.100.0` → `20000`, exactly `2.0.0`
- `0.99.100` → `10000` again

Any host gating on the packed integer alone would
misread those versions. The string form
(`tu_version()`) has no such limit.

## Options

1. **Keep legacy, cap minor/patch at 99.** Zero code
   change; forces 1.0.0 as the next minor and again
   at every x.99 ceiling. The cap is a numbering
   accident deciding releases — what R60 flagged.
2. **Widen in place** (re-mean `tu_version_packed()`).
   Breaking for every C ABI consumer comparing
   against old values; a stored `9908` changes
   meaning silently. Rejected.
3. **Additive v2 symbol (recommended).** Ship
   `tu_version_packed_v2()` beside the legacy symbol
   at 1.0: `major*1000000 + minor*1000 + patch`
   (minor/patch 0..999; `0.100.0` = 100000,
   `1.0.0` = 1000000, ordering preserved). Legacy
   stays readable for old consumers, deprecated in
   docs, removed no earlier than 2.0. New hosts gate
   on the string or v2, never legacy alone.
4. **Bitfield** (e.g. major<<20 | minor<<10 | patch).
   Same headroom as v2 but unreadable in logs and a
   bigger jump from the decimal habit; no advantage
   at tok-ui's scale. Rejected.

## Compat helper (shipped now, JS)

`version-compat.js` gives hosts the safe operations
today, without waiting for the C symbol decision:

- `parseVersion` / `formatVersion` / `compareVersions`
  / `atLeast` — encoding-free, the recommended gate.
- `legacyPacked(v)` — the shipped encoding, but
  **refuses** (null) minor/patch past 99 instead of
  colliding.
- `packedV2(v)` / `decodeV2(n)` — the proposed v2.
- `decodeLegacy(n)` / `convertLegacyToV2(n)` — decode
  stored legacy values, flagging `x.0.0`-shaped values
  as provenance-ambiguous (10000 may have meant
  1.0.0, 0.100.0 or 0.99.100).

## Decision owed

Erin's, with the 1.0 call: adopt option 3 (additive
v2 symbol in tokui.tok/tokui.h/Rust crate, legacy
deprecated -- then e.g. 0.99.100 packs v2 99100
while legacy must refuse/saturate by a stated
rule, never return 10000) or declare 1.0.0
deliberately (option 1's forced next minor).
0.99.97-0.99.99 shipped under the legacy encoding;
history, art, biology, geology, weather,
space-mission, robotics, aviation, marine and
energy shared the 0.99.99 ceiling patch
rather than minting a colliding 0.99.100. Until
Erin decides, nothing ships past 0.99.99 and no
packed value changes meaning.
