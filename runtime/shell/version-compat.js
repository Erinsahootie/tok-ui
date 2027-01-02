// Packed version encoding: proposal + compat helper
// (tok-ui 0.99.7): pure JS, ES5. NO breaking change:
// tu_version_packed() still returns the legacy
// major*10000 + minor*100 + patch, and nothing here
// changes any shipped symbol. This helper exists so
// hosts stop re-deriving (and mis-deriving) the
// encoding, and so the 1.0 decision is priced before
// it is made. Full proposal:
// docs/version-encoding-proposal.md.
//
// The legacy problem: minor/patch are two decimal
// digits each, so 0.100.0 packs to 10000 -- exactly
// 1.0.0. legacyPacked() therefore REFUSES (null) any
// version it cannot represent unambiguously instead
// of silently colliding; decodeLegacy() names the
// ambiguity in values that could have come from an
// out-of-range minor/patch.
//
// Proposed v2 (additive, e.g. a future
// tu_version_packed_v2() beside the legacy symbol):
//   major*1000000 + minor*1000 + patch
// minor/patch get three digits (0..999): 0.100.0 =
// 100000, 1.0.0 = 1000000, 0.99.8 = 99008 -- ordering
// preserved, no collision until minor/patch 1000.
// compareVersions() is encoding-free and is what
// hosts should gate features on today.
var VersionCompat = (function () {
  // parseVersion: parses a dotted version into numeric parts.
  function parseVersion(v) {
    if (typeof v !== "string") return null;
    var m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
    if (!m) return null;
    var p = { major: +m[1], minor: +m[2],
      patch: +m[3] };
    // Reject leading-zero spellings ("01.2.3") so a
    // version string has exactly one form.
    if (formatVersion(p) !== v.trim()) return null;
    return p;
  }
  // formatVersion: formats parsed version parts as text.
  function formatVersion(p) {
    return p.major + "." + p.minor + "." + p.patch;
  }
  // asParsed: returns the as parsed.
  function asParsed(v) {
    return typeof v === "string" ? parseVersion(v)
      : (v && typeof v === "object" &&
         isFinite(v.major) && isFinite(v.minor) &&
         isFinite(v.patch) && v.major >= 0 &&
         v.minor >= 0 && v.patch >= 0)
        ? { major: Math.floor(v.major),
            minor: Math.floor(v.minor),
            patch: Math.floor(v.patch) }
        : null;
  }
  // -1 / 0 / 1, or null when either side is invalid.
  function compareVersions(a, b) {
    var pa = asParsed(a), pb = asParsed(b);
    if (!pa || !pb) return null;
    if (pa.major !== pb.major)
      return pa.major < pb.major ? -1 : 1;
    if (pa.minor !== pb.minor)
      return pa.minor < pb.minor ? -1 : 1;
    if (pa.patch !== pb.patch)
      return pa.patch < pb.patch ? -1 : 1;
    return 0;
  }
  // atLeast: returns the at least.
  function atLeast(v, floor) {
    var c = compareVersions(v, floor);
    return c !== null && c >= 0;
  }
  // legacyRepresentable: returns the legacy representable.
  function legacyRepresentable(v) {
    var p = asParsed(v);
    return !!p && p.minor <= 99 && p.patch <= 99;
  }
  // Shipped encoding; null (refusal, not collision)
  // when minor/patch exceed two digits.
  function legacyPacked(v) {
    var p = asParsed(v);
    if (!p || p.minor > 99 || p.patch > 99)
      return null;
    return p.major * 10000 + p.minor * 100 + p.patch;
  }
  // packedV2: returns the packed v2.
  function packedV2(v) {
    var p = asParsed(v);
    if (!p || p.minor > 999 || p.patch > 999)
      return null;
    return p.major * 1000000 + p.minor * 1000 +
      p.patch;
  }
  // decodeLegacy: decodes the legacy.
  function decodeLegacy(packed) {
    if (typeof packed !== "number" ||
        !isFinite(packed) || packed < 0 ||
        Math.floor(packed) !== packed)
      return { ok: false, reason: "bad-packed" };
    var p = { major: Math.floor(packed / 10000),
      minor: Math.floor(packed / 100) % 100,
      patch: packed % 100 };
    // 10000 is 1.0.0 under the legacy rules, but also
    // what 0.100.0 / 0.99.100 would have packed to:
    // any x.0.0-shaped value is provenance-ambiguous.
    var ambiguous = p.major > 0 && p.minor === 0 &&
      p.patch === 0;
    return { ok: true, version: formatVersion(p),
      parsed: p, ambiguous: ambiguous,
      note: ambiguous
        ? "could also be " + (p.major - 1) +
          ".100.0 under out-of-range packing"
        : null };
  }
  // decodeV2: decodes the v2.
  function decodeV2(packed) {
    if (typeof packed !== "number" ||
        !isFinite(packed) || packed < 0 ||
        Math.floor(packed) !== packed)
      return { ok: false, reason: "bad-packed" };
    var p = { major: Math.floor(packed / 1000000),
      minor: Math.floor(packed / 1000) % 1000,
      patch: packed % 1000 };
    return { ok: true, version: formatVersion(p),
      parsed: p, ambiguous: false };
  }
  // Migrate a stored legacy packed value to v2,
  // carrying the ambiguity flag instead of hiding it.
  function convertLegacyToV2(packed) {
    var d = decodeLegacy(packed);
    if (!d.ok) return d;
    return { ok: true, version: d.version,
      packedV2: packedV2(d.parsed),
      ambiguous: d.ambiguous, note: d.note };
  }

  return { parseVersion: parseVersion,
    formatVersion: formatVersion,
    compareVersions: compareVersions,
    atLeast: atLeast,
    legacyRepresentable: legacyRepresentable,
    legacyPacked: legacyPacked,
    packedV2: packedV2,
    decodeLegacy: decodeLegacy,
    decodeV2: decodeV2,
    convertLegacyToV2: convertLegacyToV2,
    PROPOSAL: {
      legacy: "major*10000+minor*100+patch " +
        "(minor/patch 0..99; shipped, unchanged)",
      v2: "major*1000000+minor*1000+patch " +
        "(minor/patch 0..999; additive symbol, " +
        "not yet shipped)",
      recommendation: "add tu_version_packed_v2() " +
        "beside the legacy symbol at 1.0; deprecate " +
        "legacy reads; never re-mean the legacy " +
        "value in place" } };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = VersionCompat;
if (typeof globalThis !== "undefined")
  globalThis.VersionCompat = VersionCompat;
