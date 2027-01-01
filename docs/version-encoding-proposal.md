# Packed version encoding — proposal (0.99.7)

Status: **proposal; no breaking change has been
released. The ceiling has been reached at 0.99.99
(packed 9999): there is no representable next 0.99.x,
so this decision gates any further release.**
`tu_version_packed()` / `tokui_version()` return the
legacy value, `VERSION` is the source of truth, and
0.99.x patches continue pending a maintainer decision
on 1.0. Helper: `runtime/shell/version-compat.js`.

## The problem

Legacy encoding: `major*10000 + minor*100 + patch`.
Minor and patch get two decimal digits each, so the
encoding cannot represent a minor or patch past 99:

- `0.99.8` → `9908` (valid)
- `0.100.0` → `10000`, which is exactly `1.0.0`
- `1.100.0` → `20000`, exactly `2.0.0`
- `0.99.100` → `10000` again

Any host validating solely against the packed integer would
misread those versions. The string form
(`tu_version()`) has no such limit.

## Options

1. **Keep legacy, cap minor/patch at 99.** Zero code
   change; forces 1.0.0 as the next minor and again
   at every x.99 ceiling. The cap is a numbering
   constraint determining the release sequence, as
   identified by the R60 audit.
2. **Widen in place** (redefine the meaning of
   `tu_version_packed()`). Breaking for every C ABI
   consumer comparing against existing values; a stored `9908` changes
   meaning silently. Rejected.
3. **Additive v2 symbol (recommended).** Introduce
   `tu_version_packed_v2()` beside the legacy symbol
   at 1.0: `major*1000000 + minor*1000 + patch`
   (minor/patch 0..999; `0.100.0` = 100000,
   `1.0.0` = 1000000, ordering preserved). Legacy
   remains readable for existing consumers, is deprecated
   in the documentation, and is removed no earlier than
   2.0. New hosts should validate against the string or
   v2 value, not the legacy value alone.
4. **Bitfield** (e.g. major<<20 | minor<<10 | patch).
   Same headroom as v2 but less readable in logs and a
   larger departure from the decimal convention, with no
   advantage at the current scale. Rejected.

## Compatibility helper (available, JavaScript)

`version-compat.js` provides hosts with safe operations
without requiring the C symbol decision first:

- `parseVersion` / `formatVersion` / `compareVersions`
  / `atLeast` — encoding-free; recommended validation
  method.
- `legacyPacked(v)` — the current encoding, but
  **refuses** (null) minor/patch past 99 instead of
  colliding.
- `packedV2(v)` / `decodeV2(n)` — the proposed v2.
- `decodeLegacy(n)` / `convertLegacyToV2(n)` — decode
  stored legacy values, flagging `x.0.0`-shaped values
  as provenance-ambiguous (10000 may have meant
  1.0.0, 0.100.0 or 0.99.100).

## Decision required

Maintainer approval is required, together with the 1.0
decision: adopt option 3 (additive
v2 symbol in tokui.tok/tokui.h/Rust crate, with the
legacy function deprecated; for example, 0.99.100 packs
as v2 99100
while the legacy function must refuse or saturate under
a specified rule and must not return 10000), or approve
1.0.0 as the planned release (option 1's forced next
minor).
0.99.97-0.99.99 were released under the legacy encoding;
history, art, biology, geology, weather,
space-mission, robotics, aviation, marine and
energy shared the 0.99.99 ceiling patch
rather than creating a colliding 0.99.100. Pending the
maintainer decision, no release will be issued beyond
0.99.99 and no packed value will change meaning.
